import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import type { LineBody } from '@/shared/contract/task-asks';
import { invokeOf } from '@/tests/helpers/fake-operations';

import en from '../../../../../../messages/en.json';
import { did, lineOf, ran, saidOf, talkOf, turnOf } from '../../../model/talk/talk.fixture';
import { createTalkGroups } from '../../../model/talk/talk-rows';
import { TalkGroupRows, useTalkMarkdown } from './TalkGroupRows';
import { TalkSeat } from './TalkSeat';

/** Draws `gpj.exe` as `exe.jpg`. */
const TURNED = '\u202e';
const SPELLED = String.raw`\u{202e}`;

const of = { task: 'task', terminal: 't' };
const seatTalk = (command: string) => talkOf({ stands: 'works', turns: [turnOf('one')], lines: [lineOf('r', ran(command, 'runs'))] });

function Talk({ bodies }: { bodies: LineBody[] }) {
  const markdown = useTalkMarkdown();
  const groups = createTalkGroups()({ lines: bodies.map((body, at) => lineOf(`l${at}`, body)), turns: [turnOf('one')] });
  return <>{groups.map((group) => <TalkGroupRows key={group.id} of={of} group={group} markdown={markdown} onPress={() => {}} />)}</>;
}
const show = (...bodies: LineBody[]) => render(<IntlProvider locale="en" messages={en}><Talk bodies={bodies} /></IntlProvider>);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('spells out a character that would turn a name or a command round, wherever one is shown', () => {
  const hidden = `photo${TURNED}gpj.exe`;
  const { container } = show(
    { kind: 'person', text: hidden, written: 'elsewhere' },
    saidOf(`I ran **${hidden}** and \`${hidden}\``),
    did({ tool: 'Edit', does: 'change', files: [hidden] }),
    ran(`open ${hidden}`),
    did({ tool: hidden, does: 'other' }),
    { kind: 'answer', step: null, helper: null, asked: { kind: 'leave', step: { tool: 'Bash', does: 'run', files: [], command: `rm ${hidden}`, description: null, changed: null, helper: null, isCut: false } }, answer: { kind: 'refused', reason: hidden } },
    { kind: 'answer', step: null, helper: null, asked: { kind: 'choice', questions: [{ text: hidden, takesSeveral: false, options: [] }] }, answer: { kind: 'chose', picked: [[hidden]] } },
  );
  for (const row of screen.getAllByTestId('talk-steps')) fireEvent.click(row.querySelector('button')!);
  render(<IntlProvider locale="en" messages={en}><TalkSeat talk={seatTalk(`open ${hidden}`)} nowMs={0} onOpenTerminal={() => {}} /></IntlProvider>);
  expect(container.textContent!.split(SPELLED).length, 'each place shows the character').toBeGreaterThan(10);
  expect(screen.getByTestId('talk-running').textContent).toBe(`open photo${SPELLED}gpj.exe`);
  expect(document.body.innerHTML).not.toContain(TURNED);
});

it('shows the whole command in the opened row, where the row holds a part of it', async () => {
  const [whole, part] = [`echo ${TURNED}one two three`, 'echo one'];
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke: invokeOf({
    task_talk_step: () => ({ given: { kind: 'command', command: whole, description: null, inBackground: false, limitMs: null, others: [] }, returned: { text: 'one', shows: { kind: 'all' } } }),
  }) });
  show({ ...(ran(part) as Extract<LineBody, { kind: 'step' }>), returned: 'kept' });
  fireEvent.click(screen.getByTestId('talk-steps').querySelector('button')!);
  expect((await screen.findByTestId('talk-given')).textContent).toBe(`echo ${SPELLED}one two three`);
  expect(screen.getByTestId('talk-output').textContent).toBe('one');
});

it('opens a step whose command is cut though it gave nothing back', async () => {
  const [whole, part] = ['echo one two three', 'echo one'];
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke: invokeOf({
    task_talk_step: () => ({ given: { kind: 'command', command: whole, description: null, inBackground: false, limitMs: null, others: [] }, returned: null }),
  }) });
  show(did({ command: part, isCut: true }));
  fireEvent.click(screen.getByTestId('talk-steps').querySelector('button')!);
  expect((await screen.findByTestId('talk-given')).textContent).toBe(whole);
});
