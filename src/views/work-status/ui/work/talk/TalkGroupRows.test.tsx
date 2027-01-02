import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import type { FailedBy, KeptDetail, LineBody, TalkView } from '@/shared/contract/task-asks';
import { invokeOf } from '@/tests/helpers/fake-operations';

import en from '../../../../../../messages/en.json';
import { changed, did, lineOf, momentAt, ran, readOf, saidOf, START, talkOf, turnOf } from '@/shared/lib/agent-chat/talk/talk.fixture';
import { createTalkGroups } from '../../../model/talk/talk-rows';
import { TalkGroupRows, useTalkMarkdown } from './TalkGroupRows';
import { TalkStands } from './TalkSeat';
import { TaskFolder } from './use-shown-command';

/** Draws `gpj.exe` as `exe.jpg`. */
const TURNED = '\u202e';
const SPELLED = String.raw`\u{202e}`;

const of = { task: 'task', terminal: 't' };
const seatTalk = (command: string) => talkOf({ stands: 'works', turns: [turnOf('one')], lines: [lineOf('r', ran(command, 'runs'))] });

function Talk({ bodies }: { bodies: LineBody[] }) {
  const markdown = useTalkMarkdown();
  const groups = createTalkGroups()({ lines: bodies.map((body, at) => lineOf(`l${at}`, body)), turns: [turnOf('one')] });
  return <>{groups.map((group) => <TalkGroupRows key={group.id} of={of} group={group} isNewest isAlone={false} isQueued={false} doing={null} markdown={markdown} onPress={() => {}} />)}</>;
}
const show = (...bodies: LineBody[]) => render(<IntlProvider locale="en" messages={en}><Talk bodies={bodies} /></IntlProvider>);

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
  show({ kind: 'person', text: `Fix the login.\n\n${added}\n`, added, written: 'at-the-start' }, saidOf('Fixed.'));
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
  render(<IntlProvider locale="en" messages={en}><TaskFolder value="/w/shop"><Talk bodies={[ran(command)]} /></TaskFolder></IntlProvider>);
  openRow();
  const row = within(screen.getByTestId('talk-steps')).getAllByRole('button')[0]!;
  expect([row.textContent, row.title]).toEqual(['pnpm testRan 1 command', command]);
  const step = screen.getByTestId('talk-step').querySelector('[title]')!;
  expect([step.textContent, step.getAttribute('title')]).toEqual(['pnpm test', command]);
  openStep();
  expect((await screen.findByTestId('talk-given')).textContent).toBe(command);
});

it('says that a command that failed passed since', () => {
  show(ran('pnpm test', 'failed'), ran('pnpm test'));
  expect(screen.getByTestId('talk-steps').textContent).toContain('1 failed, then passed');
});

const ended = (by: FailedBy) => talkOf({ stands: 'failed', turns: [turnOf('one', { endedAt: momentAt(5), ended: { kind: 'failed', by } })] });
const isOffered = (talk: TalkView, nowMs = 0) => {
  cleanup();
  render(<IntlProvider locale="en" timeZone="UTC" messages={en}><TalkStands of={{ task: 'a', terminal: 't' }} account={null} talk={talk} nowMs={nowMs} told={{ work: false, answer: false }} onOpenTerminal={() => {}} /></IntlProvider>);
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

it('says once that the agent works and that it answered: where the row or the end of the answer does not', () => {
  const stands = (talk: TalkView, told: { work: boolean; answer: boolean }) => {
    cleanup();
    render(<IntlProvider locale="en" timeZone="UTC" messages={en}><TalkStands of={{ task: 'a', terminal: 't' }} account={null} talk={talk} nowMs={START} told={told} onOpenTerminal={() => {}} /></IntlProvider>);
    return screen.queryByTestId('talk-seat') !== null;
  };
  const answered = talkOf({ stands: 'answered', turns: [turnOf('one', { endedAt: momentAt(5) })] });
  expect([stands(seatTalk('ls'), { work: false, answer: false }), stands(seatTalk('ls'), { work: true, answer: false })]).toEqual([true, false]);
  expect([stands(answered, { work: false, answer: false }), stands(answered, { work: false, answer: true })]).toEqual([true, false]);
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

it('says of folded rows what failed among them', () => {
  const bodies = Array.from({ length: 10 }, (_, at) => [saidOf(`Step ${at}.`), at === 1 ? ran('pnpm test', 'failed') : ran(`ls ${at}`)]).flat();
  const [group] = createTalkGroups()({ lines: [...bodies, saidOf('Done.')].map((body, at) => lineOf(`l${at}`, body)), turns: [turnOf('one', { endedAt: momentAt(5), ended: { kind: 'whole' } })] });
  const Over = () => <TalkGroupRows of={of} group={group!} isNewest isAlone isQueued={false} doing={null} markdown={useTalkMarkdown()} onPress={() => {}} />;
  render(<IntlProvider locale="en" timeZone="UTC" messages={en}><Over /></IntlProvider>);
  expect(screen.getByTestId('talk-before').textContent).toBe('5 earlier steps1 failed');
});

it('stands open at work only where it shows more than its own name', () => {
  const at = (...bodies: LineBody[]) => {
    cleanup();
    const [group] = createTalkGroups()({ lines: bodies.map((body, index) => lineOf(`l${index}`, body)), turns: [turnOf('one')] });
    const Now = () => <TalkGroupRows of={of} group={group!} isNewest isAlone isQueued={false} doing="works" markdown={useTalkMarkdown()} onPress={() => {}} />;
    render(<IntlProvider locale="en" timeZone="UTC" messages={en}><Now /></IntlProvider>);
    return within(screen.getByTestId('talk-steps')).getAllByRole('button')[0]!.getAttribute('aria-expanded');
  };
  expect([at(ran('pnpm test', 'runs')), at(saidOf('I will test it.'), ran('pnpm test', 'runs')), at(ran('ls'), ran('pnpm test', 'runs'))]).toEqual(['false', 'true', 'true']);
});

it('goes on saying of a turn that it was stopped once another one came after it', () => {
  const groups = createTalkGroups()({
    lines: [{ ...lineOf('a', { kind: 'person', text: 'Slow', added: null, written: 'elsewhere' }), turn: 'one' }, { ...lineOf('b', { kind: 'person', text: 'Next', added: null, written: 'elsewhere' }), turn: 'two' }],
    turns: [turnOf('one', { endedAt: momentAt(5), ended: { kind: 'stopped' } }), turnOf('two', { endedAt: momentAt(9), ended: { kind: 'stopped' } })],
  });
  render(<IntlProvider locale="en" timeZone="UTC" messages={en}>{groups.map((group) => <TalkGroupRows key={group.id} of={of} group={group} isNewest={group === groups.at(-1)} isAlone={false} isQueued={false} doing={null} markdown={{}} onPress={() => {}} />)}</IntlProvider>);
  expect(groups).toHaveLength(2);
  expect(screen.getAllByTestId('talk-was-stopped').map(({ textContent }) => textContent)).toEqual([en.workStatus.startWork.stopped]);
});

it('leaves the words standing as their turn ends', async () => {
  const drawnAt = (turn: Parameters<typeof turnOf>[1]) => {
    const [group] = createTalkGroups()({ lines: [lineOf('w', saidOf('Done.\n\nThe fee is rounded down.'))], turns: [turnOf('one', turn)] });
    return <IntlProvider locale="en" timeZone="UTC" messages={en}><TalkGroupRows of={of} group={group!} isNewest isAlone isQueued={false} doing={null} markdown={markdown} onPress={() => {}} /></IntlProvider>;
  };
  const markdown = {};
  const { rerender } = render(drawnAt({}));
  const words = await screen.findByText('Done.', { selector: 'p' });
  expect(screen.queryByTestId('talk-answer-foot')).toBeNull();
  rerender(drawnAt({ endedAt: momentAt(5), ended: { kind: 'whole' } }));
  expect(screen.getByTestId('talk-answer-foot')).toBeInTheDocument();
  expect(screen.getByText('Done.')).toBe(words);
});

it('shows a masked answer as it was written once it is pressed, and copies what it shows', async () => {
  const copied: string[] = [];
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: async (text: string) => { copied.push(text); } } });
  const [group] = createTalkGroups()({ lines: [lineOf('w', { kind: 'words', text: 'TOKEN=abc123', shown: 'TOKEN=••••', heard: { kind: 'whole' } }, 'one')], turns: [turnOf('one', { ended: { kind: 'whole' } })] });
  function Answer() {
    return <TalkGroupRows of={of} group={group!} isNewest isAlone isQueued={false} doing={null} markdown={useTalkMarkdown()} onPress={() => {}} />;
  }
  render(<IntlProvider locale="en" timeZone="UTC" messages={en}><Answer /></IntlProvider>);
  const answer = screen.getByTestId('talk-words');
  expect(answer).toHaveTextContent('TOKEN=••••');
  await act(async () => { fireEvent.click(screen.getByTestId('talk-answer-copy')); });
  fireEvent.click(screen.getByRole('button', { name: 'Show original' }));
  expect(answer).toHaveTextContent('TOKEN=abc123');
  await act(async () => { fireEvent.click(screen.getByTestId('talk-answer-copy')); });
  expect(copied).toEqual(['TOKEN=••••', 'TOKEN=abc123']);
});
