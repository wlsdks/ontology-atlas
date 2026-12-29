import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import type { FailedBy, KeptDetail, LineBody, TalkView } from '@/shared/contract/task-asks';
import { invokeOf } from '@/tests/helpers/fake-operations';

import en from '../../../../../../messages/en.json';
import { changed, did, lineOf, momentAt, ran, saidOf, START, talkOf, turnOf } from '@/shared/lib/agent-chat/talk/talk.fixture';
import { createTalkGroups } from '../../../model/talk/talk-rows';
import { TalkGroupRows, useTalkMarkdown } from './TalkGroupRows';
import { TalkSeat } from './TalkSeat';
import { TaskFolder } from './use-shown-command';

/** Draws `gpj.exe` as `exe.jpg`. */
const TURNED = '\u202e';
const SPELLED = String.raw`\u{202e}`;

const of = { task: 'task', terminal: 't' };
const seatTalk = (command: string) => talkOf({ stands: 'works', turns: [turnOf('one')], lines: [lineOf('r', ran(command, 'runs'))] });

function Talk({ bodies }: { bodies: LineBody[] }) {
  const markdown = useTalkMarkdown();
  const groups = createTalkGroups()({ lines: bodies.map((body, at) => lineOf(`l${at}`, body)), turns: [turnOf('one')] });
  return <>{groups.map((group) => <TalkGroupRows key={group.id} of={of} group={group} isNewest isQueued={false} markdown={markdown} onPress={() => {}} />)}</>;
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
  // One kind stands open at a time.
  for (const row of screen.getAllByTestId('talk-steps')) {
    fireEvent.click(row);
    expect(screen.getByTestId('talk-step').textContent, row.dataset.act).toContain(SPELLED);
    expect(document.body.innerHTML).not.toContain(TURNED);
  }
  render(<IntlProvider locale="en" messages={en}><TalkSeat talk={seatTalk(`open ${hidden}`)} nowMs={0} onOpenTerminal={() => {}} /></IntlProvider>);
  expect(container.textContent!.split(SPELLED).length, 'each place shows the character').toBeGreaterThan(8);
  expect(screen.getByTestId('talk-running').textContent).toBe(`open photo${SPELLED}gpj.exe`);
  expect(document.body.innerHTML).not.toContain(TURNED);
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
const openRow = () => fireEvent.click(screen.getByTestId('talk-steps'));

it('opens a step whose command is cut to the whole of it, though it gave nothing back', async () => {
  const whole = `echo ${TURNED}one two three`;
  holds({ given: commandOf(whole), returned: null });
  show(did({ command: 'echo one', isCut: true }));
  openRow();
  expect((await screen.findByTestId('talk-given')).textContent).toBe(`echo ${SPELLED}one two three`);
  expect(screen.queryByTestId('talk-output-gone')).toBeNull();
});

it('opens every command to its text above what it gave back', async () => {
  holds({ given: commandOf('pnpm test'), returned: returned('214 passed') });
  show(withReturned(ran('pnpm test'), 'kept'));
  openRow();
  const [given, output] = [await screen.findByTestId('talk-given'), screen.getByTestId('talk-output')];
  expect([given.textContent, output.textContent]).toEqual(['pnpm test', '214 passed']);
  expect(given.compareDocumentPosition(output) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('still shows a command whose output is held no more', async () => {
  holdsNothing();
  show(withReturned(ran('pnpm test'), 'let-go'));
  openRow();
  expect((await screen.findByTestId('talk-given')).textContent).toBe('pnpm test');
  expect(screen.getByTestId('talk-output-gone')).toBeTruthy();
});

it('says nothing is missing of a command that gave nothing back', async () => {
  holdsNothing();
  show(ran('git add src'));
  openRow();
  expect((await screen.findByTestId('talk-given')).textContent).toBe('git add src');
  expect(screen.queryByTestId('talk-output-gone')).toBeNull();
});

it('opens a changed file to its change, without the whole file the tool tells back', async () => {
  holds({ given: { kind: 'edit', file: 'src/a.ts', before: 'one', after: 'two', everywhere: false, others: [] }, returned: returned('{"originalFile":"one"}') });
  show(withReturned(changed('src/a.ts', 1, 1), 'kept'));
  openRow();
  const change = await screen.findByTestId('talk-change');
  expect(change.textContent).toContain('one');
  expect(change.textContent).toContain('two');
  expect(screen.queryByTestId('talk-output')).toBeNull();
});

it('leaves the step into the folder of the task out of a line, and nothing out of the opened step', async () => {
  const command = 'cd /w/shop && pnpm test';
  holds({ given: commandOf(command), returned: null });
  const talk = seatTalk(command);
  render(
    <IntlProvider locale="en" messages={en}>
      <TaskFolder value="/w/shop"><Talk bodies={[ran(command), saidOf('x'), ran('cd /w/other && ls')]} /><TalkSeat talk={talk} nowMs={0} onOpenTerminal={() => {}} /></TaskFolder>
    </IntlProvider>,
  );
  const [own, other] = screen.getAllByTestId('talk-steps');
  fireEvent.click(own!);
  expect((await screen.findByTestId('talk-given')).textContent).toBe(command);
  expect([own!.textContent, own!.title]).toEqual(['Ranpnpm test', `Ran 1 command: ${command}`]);
  const step = screen.getByTestId('talk-step').querySelector('[title]')!;
  expect([step.textContent, step.getAttribute('title')]).toEqual(['pnpm test', command]);
  expect(other!.textContent).toContain('cd /w/other && ls');
  const running = screen.getByTestId('talk-running');
  expect([running.textContent, running.title]).toEqual(['pnpm test', command]);
});

it('says that a command that failed passed since', () => {
  show(ran('pnpm test', 'failed'), ran('pnpm test'));
  expect(screen.getByTestId('talk-steps').textContent).toContain('1 failed, then passed');
});

const ended = (by: FailedBy) => talkOf({ stands: 'failed', turns: [turnOf('one', { endedAt: momentAt(5), ended: { kind: 'failed', by } })] });
const isOffered = (talk: TalkView, nowMs = 0) => {
  cleanup();
  render(<IntlProvider locale="en" timeZone="UTC" messages={en}><TalkSeat talk={talk} nowMs={nowMs} onOpenTerminal={() => {}} /></IntlProvider>);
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
