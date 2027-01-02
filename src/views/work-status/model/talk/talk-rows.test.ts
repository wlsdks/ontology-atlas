import { describe, expect, it } from 'vitest';

import type { AnswerGiven, Brief, LineBody, TalkLine, TalkTurn } from '@/shared/contract/task-asks';

import { askedOf, changed, did, lineOf, momentAt, ran, readOf, saidOf, talkOf, turnOf } from '@/shared/lib/agent-chat/talk/talk.fixture';
import { createTalkGroups, type StepsOfKind } from './talk-rows';

const groupsOf = (lines: TalkLine[], turns: TalkTurn[] = [turnOf('one')]) => createTalkGroups()({ lines, turns });
const rowsOf = (...bodies: LineBody[]) => groupsOf(bodies.map((body, at) => lineOf(`l${at}`, body))).flatMap(({ rows }) => rows);
const kindsOf = (...bodies: LineBody[]): readonly StepsOfKind[] => rowsOf(...bodies).flatMap((row) => (row.kind === 'steps' ? row.kinds : []));
const leave = (command: string): Brief => ({ kind: 'leave', step: (ran(command) as Extract<LineBody, { kind: 'step' }>).step });
const answered = (asked: Brief, answer: AnswerGiven, step: string | null = null): LineBody => ({ kind: 'answer', step, helper: null, asked, answer });

it('names a turn by the words of the person, without the request Atlas put behind them', () => {
  const [group] = groupsOf([lineOf('p1', { kind: 'person', text: 'Fix it.\n\nThen report.', added: 'Then report.', written: 'here' }), lineOf('w1', saidOf('Done.'))]);
  expect(group!.opening).toBe('Fix it.');
});

describe('the steps between two texts', () => {
  it('fold to one row of each kind, changed files first', () => {
    const kinds = kindsOf(readOf('src/a.ts'), ran('ls'), changed('src/b.ts', 4, 1), changed('src/b.ts', 1, 0), changed('src/c.test.ts', 2, 2), did({ tool: 'Grep', does: 'search', command: 'x' }));
    expect(kinds.map(({ act, count, names, more, lines }) => [act, count, names, more, lines])).toEqual([
      ['changed', 2, ['b.ts', 'c.test.ts'], 0, { added: 7, removed: 3 }],
      ['ran', 1, ['ls'], 0, null],
      ['read', 1, ['a.ts'], 0, null],
      ['used', 1, ['Grep x'], 0, null],
    ]);
  });

  it('names the command that ran longest and how many files more than two there are', () => {
    const [run, read] = kindsOf(ran('ls', 'done', 0, 1), ran('pnpm test', 'failed', 1, 99), ran('pwd', 'done', null, 500), readOf('a/x.ts'), readOf('b/y.ts'), readOf('c/z.ts'));
    expect([run!.names, run!.more, run!.failed]).toEqual([['pnpm test'], 2, 1]);
    expect([read!.names, read!.more]).toEqual([['x.ts'], 2]);
  });

  it('gives no sum of lines where one change did not say its own, and counts no file a failed change left', () => {
    const uncounted = did({ tool: 'Edit', does: 'change', files: ['src/d.ts'] });
    expect(kindsOf(changed('src/b.ts', 4, 1), uncounted)[0]!.lines).toBeNull();
    const [one] = kindsOf(changed('src/b.ts', 4, 1), changed('src/no.ts', 9, 9, 'failed'));
    expect([one!.count, one!.names, one!.failed, one!.lines]).toEqual([1, ['b.ts'], 1, { added: 4, removed: 1 }]);
  });

  it.each<[string, LineBody[], boolean]>([
    ['the same command went through later', [ran('pnpm test', 'failed'), ran('ls'), ran('pnpm test')], true],
    ['it went through before', [ran('pnpm test'), ran('pnpm test', 'failed')], false],
    ['another one went through', [ran('pnpm test src', 'failed'), ran('pnpm test')], false],
    ['one of two went through', [ran('a', 'failed'), ran('b', 'failed'), ran('a')], false],
    ['it failed again', [ran('a', 'failed'), ran('a', 'failed')], false],
    ['only the beginning of both is here', [did({ command: 'a', isCut: true }, 'failed'), did({ command: 'a', isCut: true })], false],
    ['none failed', [ran('a'), ran('a')], false],
  ])('tell whether what failed passed since: %s', (_, bodies, passedSince) => {
    expect(kindsOf(...bodies)[0]!.passedSince).toBe(passedSince);
  });

  it('hold one that still runs, count it once it ends, and keep their row', () => {
    const fold = createTalkGroups();
    const [first, second] = [lineOf('s1', ran('ls', 'runs')), lineOf('s2', ran('pwd'))];
    const before = fold({ lines: [first, second], turns: [] })[0]!.rows;
    const after = fold({ lines: [lineOf('s1', ran('ls')), second], turns: [] })[0]!.rows;
    expect(before[0]).toMatchObject({ kind: 'steps', id: 's1', kinds: [{ count: 1 }] });
    expect(after[0]).toMatchObject({ kind: 'steps', id: 's1', kinds: [{ count: 2 }] });
    expect(rowsOf(ran('ls', 'runs'))).toMatchObject([{ kind: 'steps', kinds: [], steps: [{ id: 'l0' }] }]);
  });
});

describe('a sentence', () => {
  const turn = (ended: boolean) => [turnOf('one', ended ? { ended: { kind: 'whole' }, endedAt: momentAt(5) } : {})];
  const told = (bodies: LineBody[], ended = false) => groupsOf(bodies.map((body, at) => lineOf(`l${at}`, body)), turn(ended))[0]!.rows.map((row) => (row.kind === 'steps' ? [row.id, row.said, row.steps.length] : [row.id, row.kind]));

  it('heads the steps after it, in the row it began as', () => {
    expect(told([saidOf('I will look.')])).toEqual([['l0', 'I will look.', 0]]);
    expect(told([saidOf('I will look.'), ran('ls', 'runs'), ran('pwd')])).toEqual([['l0', 'I will look.', 2]]);
  });

  it('is text where nothing was done after it, and as the last thing of a turn that is over', () => {
    expect(told([saidOf('One.'), saidOf('Two.'), ran('ls'), saidOf('Done.')], true)).toEqual([['l0', 'words'], ['l1', 'Two.', 1], ['l3', 'words']]);
  });

  it.each(['Two\nlines', '- a point', '# A heading', '1. First', 'See [this](https://a.test)', 'x'.repeat(161)])('heads nothing where it is more than a line of prose: %s', (text) => {
    expect(told([saidOf(text), ran('ls')])).toEqual([['l0', 'words'], ['l1', null, 1]]);
  });
});

describe('a question that is over', () => {
  const choice: Brief = { kind: 'choice', questions: [{ text: 'Which one?', takesSeveral: true, options: [] }] };

  it('shows what was picked, and a refusal with its reason in place of its step', () => {
    expect(rowsOf(answered(choice, { kind: 'chose', picked: [['A', 'B']] }))).toMatchObject([{ kind: 'picks', picks: [{ question: 'Which one?', answer: 'A, B' }] }]);
    const refused = rowsOf(ran('rm -rf x', 'refused'), answered(leave('rm -rf x'), { kind: 'refused', reason: 'Not that' }, 'l0'));
    expect(refused).toMatchObject([{ kind: 'record', said: 'refused', about: 'rm -rf x' }, { kind: 'person', text: 'Not that' }]);
  });

  it('says of a step that was refused and never asked here what it was, and counts it among nothing done', () => {
    const rows = rowsOf(did({ tool: 'Write', does: 'change', files: ['src/a.ts'] }, 'done'), did({ tool: 'Write', does: 'change', files: ['src/b.ts'] }, 'refused'));
    expect(rows).toMatchObject([{ kind: 'steps', kinds: [{ count: 1, names: ['a.ts'], failed: 0 }] }, { kind: 'record', said: 'notLetGo', about: 'src/b.ts' }]);
  });

  it('leaves nothing of one that was allowed, and does not part the steps around it', () => {
    expect(kindsOf(ran('ls'), answered(leave('ls'), { kind: 'allowed' }), ran('pwd')).map(({ count }) => count)).toEqual([2]);
  });

  it('says that one went back to the terminal, and nothing where nobody knows', () => {
    expect(rowsOf(answered(leave('git push'), { kind: 'elsewhere' }))).toMatchObject([{ said: 'asked', isBackInTerminal: true }]);
    expect(rowsOf(answered({ kind: 'plan', plan: '# Move the rule\n\nText' }, { kind: 'unknown' }))).toMatchObject([{ kind: 'plan', became: 'asked', about: 'Move the rule', isBackInTerminal: false }]);
  });
});

describe('a plan the person was asked about', () => {
  const plan: Brief = { kind: 'plan', plan: '# Move the rule\n\nText' };
  const of = (answer: AnswerGiven, state: Parameters<typeof did>[1]) => rowsOf(did({ tool: 'ExitPlanMode', does: 'other' }, state), answered(plan, answer, 'l0'));

  it.each([
    ['allowed here', { kind: 'allowed' }, 'done', 'planAllowed'],
    ['answered in the terminal, and its step went through', { kind: 'elsewhere' }, 'done', 'planAllowed'],
    ['answered in the terminal, and its step was refused', { kind: 'elsewhere' }, 'refused', 'planKept'],
  ] as const)('is told with its text and without its step: %s', (_how, answer, state, became) => {
    expect(of(answer, state)).toEqual([{ kind: 'plan', id: 'l1', became, about: 'Move the rule', plan: '# Move the rule\n\nText', isBackInTerminal: false }]);
  });

  it('is told with the words it was sent back with', () => {
    expect(of({ kind: 'refused', reason: 'Tests first.' }, 'refused')).toMatchObject([{ kind: 'plan', became: 'planKept' }, { kind: 'person', text: 'Tests first.' }]);
  });

  it('is told as asked while nobody can tell the answer', () => {
    expect(of({ kind: 'elsewhere' }, 'runs')).toMatchObject([{ became: 'asked', isBackInTerminal: true }]);
  });
});

describe('what may be a secret', () => {
  const body: LineBody = { kind: 'words', text: 'TOKEN=abc123', shown: 'TOKEN=••••', told: null, heard: { kind: 'whole' } };

  it('is told masked as text and heads no steps, with what was written beside it', () => {
    expect(rowsOf(body)).toEqual([{ kind: 'words', id: 'l0', line: 'l0', text: 'TOKEN=••••', original: 'TOKEN=abc123' }]);
  });

  it('is told masked as the answer, with what another agent is given beside it', () => {
    const [group] = groupsOf([lineOf('w1', body, 'one')], [turnOf('one', { ended: { kind: 'whole' } })]);
    expect(group!.rows).toEqual([{ kind: 'words', id: 'w1', line: 'w1', text: 'TOKEN=••••', original: 'TOKEN=abc123' }]);
  });
});

describe('what was not heard', () => {
  const cut = (behind: string[]): LineBody => ({ kind: 'words', text: 'Begins', shown: null, told: null, heard: { kind: 'not-whole', behind } });

  it('is a gap where more was heard behind it', () => {
    expect(rowsOf(cut(['and ends'])).map(({ kind }) => kind)).toEqual(['words', 'gap', 'words']);
  });

  it('is no gap while the turn may still say it, and one once the turn is over', () => {
    const lines = [lineOf('w', cut([]))];
    const fold = createTalkGroups();
    expect(fold({ lines, turns: [turnOf('one')] })[0]!.rows.map(({ kind }) => kind)).toEqual(['steps']);
    expect(fold({ lines, turns: [turnOf('one', { ended: { kind: 'whole' }, endedAt: momentAt(5) })] })[0]!.rows.map(({ kind }) => kind)).toEqual(['words', 'gap']);
    expect(fold({ lines, turns: [turnOf('one', { ended: { kind: 'whole' }, endedAt: momentAt(5) })] })[0]!.answer, 'what was heard of it is the answer').toBe('w');
  });
});

describe('turns', () => {
  const two = [lineOf('p1', askedOf('First'), 'one'), lineOf('w1', saidOf('Yes'), 'one'), lineOf('p2', askedOf('Second'), 'two'), lineOf('w2', saidOf('Done'), 'two')];

  it('begin at the message that began them; one sent into a turn stays in it', () => {
    const groups = groupsOf([...two, lineOf('p3', askedOf('Also this'), 'two')]);
    expect(groups.map(({ id, opening, rows }) => [id, opening, rows.length])).toEqual([['p1', 'First', 2], ['p2', 'Second', 3]]);
  });

  it('have an answer only once they are whole, and it is the last thing said', () => {
    const [step, last] = [lineOf('s1', ran('ls'), 'one'), lineOf('w1', saidOf('Yes'), 'one')];
    const answerOf = (ended: 'whole' | 'stopped' | null, lines = [step, last]) => {
      const group = groupsOf(lines, [turnOf('one', { ended: ended && { kind: ended } })])[0]!;
      return group.answer === null ? null : group.rows.find(({ id }) => id === group.answer);
    };
    expect(answerOf('whole')).toMatchObject({ kind: 'words', text: 'Yes' });
    expect(answerOf(null)).toBeNull();
    expect(answerOf('stopped')).toBeNull();
    expect(answerOf('whole', [last, step]), 'a step came after the last words').toBeNull();
  });

  it('stay the same objects while another one grows', () => {
    const fold = createTalkGroups();
    const before = fold(talkOf({ lines: two }));
    const after = fold(talkOf({ lines: two.with(3, lineOf('w2', saidOf('Done now'), 'two')) }));
    expect(after[0]).toBe(before[0]);
    expect(after[1]).not.toBe(before[1]);
  });

  it('keep the steps already drawn while their last words grow, and not once a step ends', () => {
    const fold = createTalkGroups();
    const lines = [lineOf('s1', ran('ls')), lineOf('w1', saidOf('Yes'))];
    const steps = fold(talkOf({ lines }))[0]!.rows[0];
    expect(fold(talkOf({ lines: lines.with(1, lineOf('w1', saidOf('Yes, it'))) }))[0]!.rows[0]).toBe(steps);
    expect(fold(talkOf({ lines: lines.with(0, lineOf('s1', ran('ls', 'failed'))) }))[0]!.rows[0]).not.toBe(steps);
  });
});
