import type { ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import type { CheckRun, FailedBy, KeptDetail, LineBody, TalkView } from '@/shared/contract/task-asks';
import { invokeOf } from '@/tests/helpers/fake-operations';

import en from '../../../../../../messages/en.json';
import { askedOf, changed, did, lineOf, momentAt, ran, readOf, saidOf, START, talkOf, turnOf } from '@/shared/lib/agent-chat/talk/talk.fixture';
import { createTalkGroups } from '../../../model/talk/talk-rows';
import { useTalkMarkdown } from './AgentWords';
import { TalkGroupRows, type TalkGroupRowsProps } from './TalkGroupRows';
import { TalkStands } from './TalkSeat';
import { none, notSaid, reportOf, told } from '../came/came.fixture';
import { TaskFolder } from './use-shown-command';

/** Draws `gpj.exe` as `exe.jpg`. */
const TURNED = '\u202e';
const SPELLED = String.raw`\u{202e}`;

const of = { task: 'task', terminal: 't' };
const seatTalk = (command: string) => talkOf({ stands: 'works', turns: [turnOf('one')], lines: [lineOf('r', ran(command, 'runs'))] });

const Turn = (props: Pick<TalkGroupRowsProps, 'group'> & Partial<TalkGroupRowsProps>) => <TalkGroupRows of={of} isNewest checks={null} taskEnd={null} waitsSince={null} isQueued={false} doing={null} markdown={useTalkMarkdown()} onPress={() => {}} {...props} />;
const Page = ({ children }: { children: ReactNode }) => <IntlProvider locale="en" timeZone="UTC" messages={en}>{children}</IntlProvider>;
const groupOf = (bodies: readonly LineBody[], turn: Parameters<typeof turnOf>[1] = {}) => createTalkGroups()({ lines: bodies.map((body, at) => lineOf(`l${at}`, body)), turns: [turnOf('one', turn)] })[0]!;
const WHOLE = { endedAt: momentAt(5), ended: { kind: 'whole' } } as const;

const openLine = () => fireEvent.click(screen.getByTestId('talk-line'));
/** A turn whose line of work is opened. */
const show = (...bodies: LineBody[]) => {
  const drawn = render(<Page><Turn group={groupOf(bodies)} /></Page>);
  openLine();
  return drawn;
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('spells out a character that would turn a name or a command round, wherever one is shown', () => {
  const hidden = `photo${TURNED}gpj.exe`;
  const { container } = show(
    { kind: 'person', text: hidden, added: null, written: 'elsewhere' },
    saidOf(`I ran **${hidden}** and \`${hidden}\``),
    did({ tool: 'Edit', does: 'change', files: [hidden] }),
    ran(`open ${hidden}`),
    did({ tool: hidden, does: 'other' }),
    { kind: 'answer', step: null, helper: null, asked: { kind: 'leave', step: { tool: 'Bash', isAtlas: false, does: 'run', files: [], command: `rm ${hidden}`, description: null, changed: null, helper: null, isCut: false } }, answer: { kind: 'refused', reason: hidden } },
    { kind: 'answer', step: null, helper: null, asked: { kind: 'choice', questions: [{ text: hidden, takesSeveral: false, options: [] }] }, answer: { kind: 'chose', picked: [[hidden]] } },
  );
  openRow();
  const steps = screen.getAllByTestId('talk-step');
  expect(steps).toHaveLength(3);
  for (const step of steps) expect(step.textContent).toContain(SPELLED);
  expect(document.body.innerHTML).not.toContain(TURNED);
  expect(container.textContent!.split(SPELLED).length, 'each place shows the character').toBeGreaterThan(8);
});

it('names a question to the person in their words, not by the tool it was asked with', () => {
  show(did({ tool: 'AskUserQuestion', does: 'other' }), did({ tool: 'WebSearch', does: 'other', description: 'prices' }));
  openRow();
  expect(screen.getAllByTestId('talk-step')[0]).toHaveTextContent(en.workStatus.conversation.tool.asked);
  expect(document.body.innerHTML).not.toContain('AskUserQuestion');
  cleanup();
  show(did({ tool: 'AskUserQuestion', does: 'other' }));
  expect(screen.getByTestId('talk-steps'), 'alone it is the name of its row').toHaveTextContent(en.workStatus.conversation.tool.asked);
});

it('shows the person their own words, and what Atlas put behind them only when it is opened', () => {
  const added = 'When the work is over, say what you left out.';
  render(<Page><Turn group={groupOf([{ kind: 'person', text: `Fix the login.\n\n${added}\n`, added, written: 'at-the-start' }, saidOf('Fixed.')])} /></Page>);
  const said = screen.getByTestId('talk-person');
  const press = screen.getByRole('button', { name: 'Atlas asked for a report', expanded: false });
  expect(said.textContent).toBe('Fix the login.Atlas asked for a report');
  fireEvent.click(press);
  expect(screen.getByTestId('talk-added-text').textContent).toBe(added);
  fireEvent.click(press);
  expect(screen.queryByTestId('talk-added-text')).toBeNull();
});

const commandOf = (command: string): KeptDetail['given'] => ({ kind: 'command', command, description: null, inBackground: false, limitMs: null, others: [] });
const returned = (text: string): KeptDetail['returned'] => ({ text, shows: { kind: 'all' } });
const holds = (detail: KeptDetail) => vi.stubGlobal('__TAURI_INTERNALS__', { invoke: invokeOf({ task_talk_step: () => detail }) });
/** Rust holds nothing of the step any more. */
const holdsNothing = () => vi.stubGlobal('__TAURI_INTERNALS__', { invoke: () => Promise.reject(new Error('gone')) });
const withReturned = (body: LineBody, is: 'kept' | 'let-go') => ({ ...(body as Extract<LineBody, { kind: 'step' }>), returned: is });
const openRow = () => fireEvent.click(within(screen.getByTestId('talk-steps')).getAllByRole('button')[0]!);
const openStep = () => fireEvent.click(within(screen.getByTestId('talk-step')).getByRole('button'));

it('opens a step whose command is cut to the whole of it, though it gave nothing back', async () => {
  const whole = `echo ${TURNED}one two three`;
  holds({ given: commandOf(whole), returned: null });
  show(did({ command: 'echo one', isCut: true }));
  openRow();
  openStep();
  expect((await screen.findByTestId('talk-given')).textContent).toBe(`echo ${SPELLED}one two three`);
  expect(screen.queryByTestId('talk-output-gone')).toBeNull();
});

it('opens with its row to the end of what a command gave back, and pressed to the whole of it', async () => {
  const lines = Array.from({ length: 9 }, (_, at) => `line ${at}`);
  holds({ given: commandOf('pnpm test'), returned: returned(lines.join('\n')) });
  show(withReturned(ran('pnpm test'), 'kept'));
  openRow();
  expect((await screen.findByTestId('talk-output')).textContent).toBe(lines.slice(-6).join('\n'));
  openStep();
  expect((await screen.findByTestId('talk-output')).textContent).toBe(lines.join('\n'));
  expect(screen.queryByTestId('talk-given'), 'its line holds the whole command').toBeNull();
  openStep();
  expect(screen.queryByTestId('talk-output')).toBeNull();
});

it('shows a command its line cannot hold above what it gave back', async () => {
  const command = `pnpm test ${'a'.repeat(80)}`;
  holds({ given: commandOf(command), returned: returned('214 passed') });
  show(withReturned(ran(command), 'kept'));
  openRow();
  await screen.findByTestId('talk-output');
  openStep();
  const [given, output] = [await screen.findByTestId('talk-given'), screen.getByTestId('talk-output')];
  expect([given.textContent, output.textContent]).toEqual([command, '214 passed']);
  expect(given.compareDocumentPosition(output) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('still shows a command whose output is held no more', async () => {
  holdsNothing();
  show(withReturned(ran('pnpm test'), 'let-go'));
  openRow();
  openStep();
  expect(await screen.findByTestId('talk-output-gone')).toBeTruthy();
  expect(screen.getByTestId('talk-step').textContent).toContain('pnpm test');
});

it('says nothing is missing of a command that gave nothing back', () => {
  holdsNothing();
  show(ran('git add src'));
  openRow();
  expect(screen.getByTestId('talk-step').textContent).toBe('$git add src');
  expect(screen.queryByTestId('talk-output-gone')).toBeNull();
});

it('opens a changed file to its change, without the whole file the tool tells back', async () => {
  holds({ given: { kind: 'edit', file: 'src/a.ts', before: 'one', after: 'two', everywhere: false, others: [] }, returned: returned('{"originalFile":"one"}') });
  show(withReturned(changed('src/a.ts', 1, 1), 'kept'));
  openRow();
  openStep();
  const change = await screen.findByTestId('talk-change');
  expect(change.textContent).toContain('one');
  expect(change.textContent).toContain('two');
  expect(screen.queryByTestId('talk-output')).toBeNull();
});

it('leaves the step into the folder of the task out of a line, and nothing out of the opened step', async () => {
  const command = 'cd /w/shop && pnpm test';
  holds({ given: commandOf(command), returned: null });
  render(<Page><TaskFolder value="/w/shop"><Turn group={groupOf([ran(command)])} /></TaskFolder></Page>);
  openLine();
  openRow();
  const row = within(screen.getByTestId('talk-steps')).getAllByRole('button')[0]!;
  expect([row.textContent, row.title]).toEqual(['pnpm testRan 1 command', command]);
  const step = screen.getByTestId('talk-step').querySelector('[title]')!;
  expect([step.textContent, step.getAttribute('title')]).toEqual(['pnpm test', command]);
  openStep();
  expect((await screen.findByTestId('talk-given')).textContent).toBe(command);
});

const runOfTest = (began: number, outcome: CheckRun['outcome']): CheckRun => ({ kind: 'test', command: 'pnpm test', outcome, editsFirst: false, beganAt: momentAt(began), endedAt: momentAt(began + 5) });

it('says in each row what happened in it: where a check failed that it failed, and where it passed that it passed', () => {
  const run = runOfTest(20, { kind: 'passed', tests: 24 });
  const checks = { runs: [run], rows: [{ stands: 'passed', run }] };
  render(<Page><Turn checks={checks} group={groupOf([saidOf('I will test it.'), ran('pnpm test', 'failed', 1, 9), saidOf('I mended it.'), ran('pnpm test', 'done', 20, 25), saidOf('Done.')], WHOLE)} /></Page>);
  openLine();
  const rows = screen.getAllByTestId('talk-steps');
  const signs = rows.map((row) => [...row.querySelectorAll<SVGElement>('[data-sign]')].map(({ dataset }) => [dataset.sign, dataset.holds ?? null]));
  expect(rows.map(({ textContent }) => textContent)).toEqual(['I will test it.Tests failed', 'I mended it.24 tests passed']);
  expect(signs).toEqual([[['failed', null]], [['passed', 'true']]]);
});

it('says that a failure was mended only in the row where the same command went through', () => {
  show(ran('pnpm test', 'failed'), ran('pnpm test'));
  expect(screen.getByTestId('talk-steps').textContent).toContain('1 failed, then passed');
  cleanup();
  show(ran('pnpm test', 'failed'), saidOf('Once more.'), ran('pnpm test'), saidOf('Done.'));
  expect(screen.getAllByTestId('talk-steps')[0]!.textContent).toMatch(/failed$/);
});

const ended = (by: FailedBy) => talkOf({ stands: 'failed', turns: [turnOf('one', { endedAt: momentAt(5), ended: { kind: 'failed', by } })] });
const isOffered = (talk: TalkView, nowMs = 0) => {
  cleanup();
  render(<IntlProvider locale="en" timeZone="UTC" messages={en}><TalkStands talk={talk} nowMs={nowMs} isAnswered={false} onOpenTerminal={() => {}} /></IntlProvider>);
  return screen.queryByTestId('talk-open-terminal') !== null;
};

it('offers no terminal after an answer and a stop, as the next message goes into the box', () => {
  expect(isOffered(talkOf({ stands: 'answered', turns: [turnOf('one', { endedAt: momentAt(5), files: 2 })] }))).toBe(false);
  expect(isOffered(talkOf({ stands: 'answered', turns: [turnOf('one', { endedAt: momentAt(5) })] }))).toBe(false);
  expect(isOffered(talkOf({ stands: 'stopped' }))).toBe(false);
});

it('offers the terminal after every failure and after a long silence, and not to an agent at work', () => {
  for (const by of ['sign-in', 'too-long', 'server'] as const) expect(isOffered(ended(by)), by).toBe(true);
  const works = talkOf({ stands: 'works', lastHeardAt: momentAt(0) });
  expect([isOffered(works, START + 1_000), isOffered(works, START + 600_000), isOffered(seatTalk('ls'))]).toEqual([false, true, false]);
});

it('says that it answered only where the end of the answer does not', () => {
  const stands = (talk: TalkView, isAnswered: boolean) => {
    cleanup();
    render(<Page><TalkStands talk={talk} nowMs={START} isAnswered={isAnswered} onOpenTerminal={() => {}} /></Page>);
    return screen.queryByTestId('talk-seat') !== null;
  };
  const answered = talkOf({ stands: 'answered', turns: [turnOf('one', { endedAt: momentAt(5) })] });
  expect([stands(seatTalk('ls'), false), stands(seatTalk('ls'), true), stands(answered, false), stands(answered, true)]).toEqual([true, true, true, false]);
});

it('makes one line of the files read one after another, and opens it to each', () => {
  show(readOf('src/a.ts'), readOf('src/b.ts'), readOf('docs/c.md'), readOf('src/d.ts'), ran('ls'), readOf('src/e.ts'));
  openRow();
  const reads = screen.getByTestId('talk-reads');
  expect(reads.textContent).toBe('a.ts, b.ts, c.mdand 1 moreRead');
  fireEvent.click(within(reads).getByRole('button'));
  expect(within(reads).getAllByTestId('talk-step').map((step) => step.textContent)).toEqual(['src/a.ts', 'src/b.ts', 'docs/c.md', 'src/d.ts']);
  expect(screen.getAllByTestId('talk-step').at(-1)!.textContent, 'one alone stands as itself').toBe('src/e.tsRead');
});

it('lets one output stand open with its row, from where its last paragraph begins', async () => {
  holds({ given: null, returned: returned('Error: one\n\nTests 1 failed\nTime 2 s') });
  show(withReturned(ran('pnpm lint'), 'kept'), withReturned(ran('pnpm test'), 'kept'));
  openRow();
  expect((await screen.findAllByTestId('talk-output')).map((output) => output.textContent)).toEqual(['Tests 1 failed\nTime 2 s']);
});

const rowText = () => within(screen.getByTestId('talk-steps')).getAllByRole('button')[0]!.textContent;

it.each<[string, LineBody[], string]>([
  ['a change that failed beside a command that passed later', [changed('src/a.ts', 1, 1), changed('src/b.ts', 1, 1, 'failed'), ran('pnpm test', 'failed'), ran('pnpm test')], '2 failed'],
  ['a search that failed beside commands that went through', [ran('ls'), ran('pwd'), did({ tool: 'Grep', does: 'search', command: 'x' }, 'failed')], '1 failed'],
  ['two of three commands beside a change', [changed('src/a.ts', 1, 1), ran('a', 'failed'), ran('b', 'failed'), ran('c')], '2 failed'],
])('hides no failure of any kind: %s', (_, bodies, became) => {
  show(...bodies);
  expect(rowText()).toMatch(new RegExp(`${became}$`));
});

it('says of a step that stopped alone that it stopped', () => {
  show(ran('pnpm test', 'stopped'));
  openRow();
  expect(screen.getByTestId('talk-step').textContent).toContain('Stopped');
});

it('shows a command of several lines as more than its first', () => {
  show(ran('# check\nrm -rf build'));
  expect(rowText()).toContain('rm -rf build');
});

it('reaches the command of a tool that said what it was for', async () => {
  const command = 'tail -f log';
  holds({ given: commandOf(command), returned: null });
  show(did({ tool: 'Monitor', does: 'other', command, description: 'Watch the log' }));
  openRow();
  openStep();
  expect((await screen.findByTestId('talk-given')).textContent).toBe(command);
});

it('stands open at work only where it shows more than its own name', () => {
  const at = (...bodies: LineBody[]) => {
    cleanup();
    render(<Page><Turn group={groupOf(bodies)} doing="works" /></Page>);
    openLine();
    return within(screen.getAllByTestId('talk-steps').at(-1)!).getAllByRole('button')[0]!.getAttribute('aria-expanded');
  };
  expect([at(ran('pwd'), saidOf('I will test it.'), ran('pnpm test', 'runs')), at(ran('ls'), ran('pnpm test', 'runs'))]).toEqual(['false', 'true']);
});

it('goes on saying of a turn that it was stopped once another one came after it', () => {
  const groups = createTalkGroups()({
    lines: [{ ...lineOf('a', { kind: 'person', text: 'Slow', added: null, written: 'elsewhere' }), turn: 'one' }, { ...lineOf('b', { kind: 'person', text: 'Next', added: null, written: 'elsewhere' }), turn: 'two' }],
    turns: [turnOf('one', { endedAt: momentAt(5), ended: { kind: 'stopped' } }), turnOf('two', { endedAt: momentAt(9), ended: { kind: 'stopped' } })],
  });
  render(<Page>{groups.map((group) => <Turn key={group.id} group={group} isNewest={group === groups.at(-1)} />)}</Page>);
  expect(groups).toHaveLength(2);
  expect(screen.getAllByTestId('talk-was-stopped').map(({ textContent }) => textContent)).toEqual([en.workStatus.startWork.stopped]);
});

it('leaves the words standing as their turn ends', async () => {
  const drawnAt = (turn: Parameters<typeof turnOf>[1]) => <Page><Turn group={groupOf([ran('ls'), saidOf('Done.\n\nThe fee is rounded down.')], turn)} markdown={markdown} /></Page>;
  const markdown = {};
  const { rerender } = render(drawnAt({}));
  const words = await screen.findByText('Done.', { selector: 'p' });
  expect(screen.queryByTestId('talk-answer-foot')).toBeNull();
  rerender(drawnAt(WHOLE));
  expect(screen.getByTestId('talk-answer-foot')).toBeInTheDocument();
  expect(screen.getByText('Done.')).toBe(words);
});

it('keeps what was said and done on the way behind the line, and the newest words in full before it', () => {
  const { container } = render(<Page><Turn group={groupOf([askedOf('Fix it'), saidOf('I will look.'), ran('ls', 'done', 1, 2), saidOf('I will test it.'), ran('pnpm test', 'runs', 3)])} doing="works" /></Page>);
  expect(screen.getByTestId('talk-words')).toHaveTextContent('I will test it.');
  expect(container).not.toHaveTextContent('I will look.');
  const line = screen.getByRole('button', { name: 'What it did: Ran 1 command', expanded: false });
  fireEvent.click(line);
  expect(line).toHaveAttribute('aria-expanded', 'true');
  expect(document.getElementById(line.getAttribute('aria-controls')!)).toHaveTextContent('I will look.');
  expect(screen.getAllByText('I will test it.'), 'it is not said twice').toHaveLength(1);
});

it('has no line where nothing was done, and reads out all of a longer one with the time it took', () => {
  const at = (...bodies: LineBody[]) => {
    cleanup();
    render(<Page><Turn group={groupOf([...bodies, saidOf('Done.')], { endedAt: momentAt(95), ended: { kind: 'whole' } })} /></Page>);
    return screen.queryByTestId('talk-line');
  };
  expect(at(askedOf('Why?'))).toBeNull();
  const line = at(...['src/b.ts', 'src/c.ts'].map((file, index) => did({ does: 'change', files: [file] }, 'done', index, index + 1)), readOf('a.ts'), ran('pnpm build --filter web --mode production', 'failed', 9, 40), ran('pnpm lint', 'failed', 41, 50))!;
  expect(line).toHaveAttribute('data-form', 'line');
  expect(line).toHaveAccessibleName('What it did: Changed 2 files, pnpm build --filter web… failed, pnpm lint failed, took 1 min');
  expect(screen.getByTestId('talk-answer-foot'), 'its foot does not say it again').not.toHaveTextContent('took');
});

it('draws the report under the answer, what may be left to do first, and gives the whole text to copy', async () => {
  const copied: string[] = [];
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async (text: string) => { copied.push(text); } } });
  const whole = 'The fee is rounded down.\n\nDid: x\nDecided: y';
  const answer: LineBody = { kind: 'words', text: whole, shown: null, told: { others: 'The fee is rounded down.', report: reportOf({ did: told('x'), leftOut: none, notChecked: notSaid, decided: told('The newest coupon wins') }) }, heard: { kind: 'whole' } };
  render(<Page><Turn group={groupOf([answer], WHOLE)} /></Page>);
  expect(screen.getByTestId('talk-words').textContent).toBe('The fee is rounded down.');
  expect(screen.getAllByTestId('talk-left-open-section').map(({ textContent }) => textContent)).toEqual(['Not checkednot said', 'DecidedThe newest coupon wins', 'Did']);
  fireEvent.click(screen.getByRole('button', { name: 'Did', expanded: false }));
  expect(screen.getAllByTestId('talk-left-open-section').at(-1)).toHaveTextContent('Didx');
  await act(async () => { fireEvent.click(screen.getByTestId('talk-answer-copy')); });
  expect(copied).toEqual([whole]);
});

it('has no row for what the agent did not say it decided, and a list only where a section has several', () => {
  const report = reportOf({ did: told('x'), leftOut: told('The mail'), notChecked: told('Safari', 'A phone'), decided: notSaid });
  render(<Page><Turn group={groupOf([{ kind: 'words', text: 'Done.', shown: null, told: { others: 'Done.', report }, heard: { kind: 'whole' } }], WHOLE)} /></Page>);
  const sections = screen.getAllByTestId('talk-left-open-section');
  expect(sections.map(({ dataset }) => dataset.section)).toEqual(['notChecked', 'leftOut', 'did']);
  expect(sections.slice(0, 2).map((section) => section.querySelector('ul')!.classList.contains('list-disc'))).toEqual([true, false]);
});

it('has what was done open where the report is all that the agent said', () => {
  const report = reportOf({ did: told('Opened the pull request'), leftOut: none, notChecked: none, decided: none });
  render(<Page><Turn group={groupOf([{ kind: 'words', text: 'Did: x', shown: null, told: { others: '', report }, heard: { kind: 'whole' } }], WHOLE)} /></Page>);
  expect(screen.getByTestId('talk-left-open-section')).toHaveTextContent('DidOpened the pull request');
});

it('shows the original of a masked message on the way too', () => {
  render(<Page><Turn group={groupOf([{ kind: 'words', text: 'TOKEN=abc123', shown: 'TOKEN=••••', told: null, heard: { kind: 'whole' } }, ran('ls'), saidOf('Done.')], WHOLE)} /></Page>);
  fireEvent.click(screen.getByRole('button', { name: /^What it did/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Show original' }));
  expect(screen.getByTestId('talk-way')).toHaveTextContent('TOKEN=abc123');
});

it('calls a command failed whose tests passed before the rest of it did not', () => {
  const command = 'pnpm test && git push';
  const checks = { runs: [{ kind: 'test' as const, command, outcome: { kind: 'passed' as const, tests: 24 }, editsFirst: false, beganAt: momentAt(0), endedAt: momentAt(5) }], rows: [] };
  render(<Page><Turn group={groupOf([ran(command, 'failed', 0, 9), saidOf('The push was refused.')], WHOLE)} checks={checks} /></Page>);
  expect(document.body).toHaveTextContent(/failed/);
  expect(document.body).not.toHaveTextContent(/24 tests passed/);
});

it('sets the first sentence of an answer apart, and no sentence of a turn that goes on or was stopped', () => {
  const words = saidOf('The cart total now updates as soon as a coupon is entered, and only one stays. More.');
  const leadAt = (turn: Parameters<typeof turnOf>[1]) => {
    cleanup();
    render(<Page><Turn group={groupOf([words], turn)} /></Page>);
    return screen.queryByTestId('talk-lead')?.textContent ?? null;
  };
  expect([leadAt(WHOLE), leadAt({}), leadAt({ ...WHOLE, ended: { kind: 'stopped' } })]).toEqual(['The cart total now updates as soon as a coupon is entered, and only one stays.', null, null]);
});

it('shows a masked answer as it was written once it is pressed, and copies what it shows', async () => {
  const copied: string[] = [];
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async (text: string) => { copied.push(text); } } });
  render(<Page><Turn group={groupOf([{ kind: 'words', text: 'TOKEN=abc123', shown: 'TOKEN=••••', told: null, heard: { kind: 'whole' } }], WHOLE)} /></Page>);
  const answer = screen.getByTestId('talk-words');
  expect(answer).toHaveTextContent('TOKEN=••••');
  await act(async () => { fireEvent.click(screen.getByTestId('talk-answer-copy')); });
  fireEvent.click(screen.getByRole('button', { name: 'Show original' }));
  expect(answer).toHaveTextContent('TOKEN=abc123');
  await act(async () => { fireEvent.click(screen.getByTestId('talk-answer-copy')); });
  expect(copied).toEqual(['TOKEN=••••', 'TOKEN=abc123']);
});
