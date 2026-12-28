import { act, fireEvent, render, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { inTalk, newClaude, PANEL, resetPanel, say, stands } from '@/tests/helpers/panel-over-talk';

import { pickAhead, type PickedOfAgent } from '@/features/agent-talk';
import { folderHolds } from '@/shared/lib/agent-chat/folder-holds';

import { keptPanels } from '../model/kept-panels';
import { AgentTalkPanel } from './AgentTalkPanel';
import { AgentTalkPanelKeeper } from './AgentTalkPanelKeeper';

vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => ({ useIsScreenOnShow: () => () => true }));

/* The person writes to a second agent while the first works, and goes back to the first. */

const CLAUDE = 'claude-acp';
const CODEX = 'codex-acp';
const keyOf = (tool: string) => `project:/vault:${tool}`;
type More = Partial<Parameters<typeof AgentTalkPanel>[0]> & { isBehind?: boolean };
const dock = (tool: string | null, more: More = {}) => (
  <>
    <AgentTalkPanelKeeper />
    {tool && <AgentTalkPanel {...PANEL} {...more} key={tool} keepKey={keyOf(tool)} runtimeId={tool} />}
  </>
);
const shown = (tool: string) => within(document.querySelector<HTMLElement>(`[data-kept-agent-panel="${keyOf(tool)}"]`)!);
const settled = async () => {
  for (let turn = 0; turn < 20; turn += 1) await act(async () => {});
};

function sendTo(tool: string, value: string) {
  fireEvent.change(shown(tool).getByRole('textbox'), { target: { value } });
  fireEvent.click(shown(tool).getByTestId('talk-send'));
}

async function wordsLeft({ from = CLAUDE, to = CODEX, of = {}, more = {}, isHeldOutside = false }: {
  from?: string; to?: string; of?: PickedOfAgent; more?: More; isHeldOutside?: boolean;
} = {}) {
  const claude = newClaude();
  claude.talk.keep('old-chat', { lines: [] } as never, { program: 'claude-code' } as never);
  const view = render(dock(from, more));
  await stands('ready');
  if (isHeldOutside) act(() => folderHolds.tell('outside', [{ key: 'map', folder: '/vault', waiting: false, stop: () => {}, yields: false }]));
  else await say(claude, 'First');
  const goTo = (next: string, before: string, picked: PickedOfAgent) => {
    act(() => {
      pickAhead('/vault', next, picked);
      keptPanels.toolPicker(keyOf(before))(next);
    });
    view.rerender(dock(next, more));
  };
  goTo(to, from, of);
  await waitFor(() => expect(shown(to).queryByTestId('talk-folder-busy')).not.toBeNull());
  sendTo(to, 'For the second');
  goTo(from, to, {});
  await settled();
  return { claude, view, opened: () => claude.talk.did.opened };
}

afterEach(async () => {
  folderHolds.tell('outside', []);
  await resetPanel();
});

it('goes out with the model that was picked for it', async () => {
  const { claude, opened } = await wordsLeft({ from: CODEX, to: CLAUDE, of: { model: 'opus' } });
  await inTalk(() => claude.finish());
  await waitFor(() => expect(claude.asked).toEqual(['First', 'For the second']));
  expect(opened().at(-1)).toMatchObject({ program: 'claude-code', model: 'opus' });
});

it('goes out in the past chat that was picked for it', async () => {
  const { claude, opened } = await wordsLeft({ from: CODEX, to: CLAUDE, of: { talk: 'old-chat' } });
  await inTalk(() => claude.finish());
  await waitFor(() => expect(claude.asked).toEqual(['First', 'For the second']));
  expect(opened().at(-1)).toMatchObject({ conversation: { kind: 'goes-on', opened: 'old-chat' } });
});

it('waits for the next message of the first agent too', async () => {
  const { claude, opened } = await wordsLeft();
  sendTo(CLAUDE, 'Second');
  await waitFor(() => expect(claude.asked).toEqual(['First', 'Second']));
  await inTalk(() => claude.talk.finish());
  await settled();
  expect(opened()).toHaveLength(1);
  await inTalk(() => claude.talk.goOn());
  await settled();
  expect(opened()).toHaveLength(1);
  await inTalk(() => claude.talk.finish());
  await waitFor(() => expect(claude.asked).toEqual(['First', 'Second', 'For the second']));
});

it('waits until it is known that the first agent left nothing running', async () => {
  const { claude, opened } = await wordsLeft();
  let tell = (_left: typeof claude.talk.next.leftRunning) => {};
  claude.wire.leftRunning = () => new Promise((resolve) => { tell = resolve; });
  await inTalk(() => claude.finish());
  await settled();
  expect(opened()).toHaveLength(1);
  await act(async () => tell({ kind: 'nothing' }));
  await waitFor(() => expect(claude.asked).toEqual(['First', 'For the second']));
});

it('is answered to its end in a dock that ends a turn left running', async () => {
  const { claude } = await wordsLeft({ more: { parksTurns: 'chosen' }, isHeldOutside: true });
  await act(async () => folderHolds.tell('outside', []));
  await waitFor(() => expect(claude.asked).toEqual(['For the second']));
  await settled();
  expect(claude.talk.did.ended).toEqual([]);
  expect(keptPanels.isBusy(keyOf(CODEX))).toBe(true);
});

it.each([['left', null, {}], ['covered by another', CLAUDE, { isBehind: true }]] as const)('goes out once the first is done, with its screen %s', async (_how, tool, more) => {
  const { claude, view } = await wordsLeft();
  view.rerender(dock(tool, more));
  await settled();
  await inTalk(() => claude.finish());
  await waitFor(() => expect(claude.asked).toEqual(['First', 'For the second']));
});

it('is named as not sent where its conversation breaks', async () => {
  await wordsLeft();
  const said = vi.fn();
  keptPanels.sayThrough(said);
  await act(async () => keptPanels.crashed(keyOf(CODEX)));
  expect(said).toHaveBeenCalledWith('For the second', 'closed');
  expect(keptPanels.read().map(({ key }) => key)).toEqual([keyOf(CLAUDE)]);
});
