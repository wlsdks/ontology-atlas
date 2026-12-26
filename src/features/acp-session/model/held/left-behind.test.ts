// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';

import type { ConversationHeld, EndKeeps } from '@/shared/contract/conversations';
import type { Became } from '@/shared/lib/atlas-client/act';
import { invokeOf } from '@/tests/helpers/fake-operations';

const native = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke, Channel: class {} }));
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ label: 'main' }) }));
vi.mock('@/shared/lib/agent-chat/tauri-acp', () => ({ prepareAcpAdapter: () => Promise.resolve('ready') }));

const left = (conversation: string, over: Partial<ConversationHeld> = {}): ConversationHeld => ({
  conversation, session: 'S1', window: 'main', runtime: 'claude-acp', vaultPath: '/work/atlas', fix: null, stands: 'waits-for-person', worksForMs: null, ...over,
});
const WANTED = { runtimeId: 'claude-acp', vaultRoot: '/work/atlas', opens: { session: null } };
const NONE = { kind: 'told', goesOn: null };
const ownWindow = () => 'main';

let ended: Array<[string, EndKeeps]>;
/** The calls of a page that was just loaded, in an app that holds these. */
async function reloaded(held: ConversationHeld[], ends: Became<'agent_end'>[] = [{ kind: 'done', did: null }]) {
  vi.resetModules();
  ended = [];
  native.invoke.mockImplementation(invokeOf({
    agent_conversations: () => held,
    agent_end: {
      offer: ({ conversation, keeps }) => (ended.push([conversation, keeps]), { shown: null }),
      press: () => ends,
    },
  }));
  return import('./conversation-calls');
}
beforeEach(() => void native.invoke.mockReset());

it('takes the conversation the window held before the reload, with its open card, and ends the rest of that window', async () => {
  const { takeLeftBehind } = await reloaded([left('of-another-window', { window: 'second' }), left('of-a-fix', { fix: 'fix-1' }), left('mine'), left('of-another-folder', { vaultPath: '/work/other' })]);
  expect(await takeLeftBehind(ownWindow, WANTED), '[R-PAGE-20] a reload lost the open conversation: ask Rust with `agent_conversations`').toMatchObject({ kind: 'told', goesOn: { conversation: 'mine' } });
  expect(ended.map(([conversation]) => conversation)).toEqual(['of-a-fix', 'of-another-folder']);
  expect(await takeLeftBehind(ownWindow, WANTED)).toEqual(NONE);
  expect(ended).toHaveLength(2);
});

it.each([
  ['a blank one is wanted', left('mine'), { ...WANTED, opens: 'blank' as const }],
  ['another one was picked', left('mine'), { ...WANTED, opens: { session: 'S2' } }],
  ['its program is gone', left('mine', { stands: 'no-program' }), WANTED],
  ['it is of another folder', left('mine', { vaultPath: '/work/other' }), WANTED],
])('ends it where %s', async (_, held, wanted) => {
  const { takeLeftBehind } = await reloaded([held]);
  expect(await takeLeftBehind(ownWindow, wanted)).toEqual(NONE);
  expect(ended).toEqual([['mine', 'nothing']]);
});

it('forces the end of none that goes on: nobody pressed End', async () => {
  const { takeLeftBehind } = await reloaded([left('mine')], [{ kind: 'unknown' }]);
  expect(await takeLeftBehind(ownWindow, { ...WANTED, opens: 'blank' })).toEqual(NONE);
  expect(ended, '[R-LIFE-8] ended at once, though nobody pressed End').toEqual([['mine', 'nothing']]);
});

it('keeps one of each program in the folder for its own screen, and takes none twice', async () => {
  const { lookBack, takeLeftBehind } = await reloaded([left('mine'), left('of-codex', { runtime: 'codex-acp' }), left('mine-again')]);
  const looked = await lookBack(ownWindow, '/work/atlas');
  expect(looked).toMatchObject({ kind: 'told', left: [{ conversation: 'mine' }, { conversation: 'of-codex' }] });
  expect(ended).toEqual([['mine-again', 'nothing']]);
  expect(await takeLeftBehind(ownWindow, { ...WANTED, runtimeId: 'codex-acp' })).toMatchObject({ kind: 'told', goesOn: { conversation: 'of-codex' } });
  expect(await lookBack(ownWindow, '/work/atlas')).toMatchObject({ left: [{ conversation: 'mine' }] });
  expect(await takeLeftBehind(ownWindow, WANTED)).toMatchObject({ kind: 'told', goesOn: { conversation: 'mine' } });
  expect(await lookBack(ownWindow, '/work/atlas')).toMatchObject({ left: [] });
  expect(ended).toHaveLength(1);
});

it('ends one that no screen took once another folder is open', async () => {
  const { lookBack } = await reloaded([left('mine'), left('of-codex', { runtime: 'codex-acp' })]);
  await lookBack(ownWindow, '/work/atlas');
  expect(ended).toEqual([]);
  expect(await lookBack(ownWindow, '/work/other')).toEqual({ kind: 'told', left: [] });
  expect(ended.map(([conversation]) => conversation)).toEqual(['mine', 'of-codex']);
});

it('ends every one where no folder opened', async () => {
  const { lookBack } = await reloaded([left('mine'), left('of-codex', { runtime: 'codex-acp' })]);
  expect(await lookBack(ownWindow, null)).toEqual({ kind: 'told', left: [] });
  expect(ended.map(([conversation]) => conversation)).toEqual(['mine', 'of-codex']);
});

it('leaves alone what this page began itself', async () => {
  const { noteHeldHere, takeLeftBehind } = await reloaded([left('mine')]);
  noteHeldHere('mine');
  expect(await takeLeftBehind(ownWindow, WANTED)).toEqual(NONE);
  expect(ended).toEqual([]);
});

it('starts no second agent where nobody could say which one was left, and asks again when the person tries again', async () => {
  let isDown = true;
  const started = vi.fn();
  const opened = vi.fn();
  vi.resetModules();
  native.invoke.mockImplementation(invokeOf({
    agents_asking: () => null,
    agent_conversations: () => (isDown ? { refused: { code: 'app-closing', class: 'not-now', retry: { kind: 'never' } } } : [left('mine')]),
    agent_start: { offer: () => (started(), { shown: { conversation: 'second' } }), press: () => [{ kind: 'done', did: null }] },
    agent_conversation: { open: ({ conversation }) => void opened(conversation) },
  }));
  const { createHeldSession } = await import('./held-session');
  const session = createHeldSession({
    runtimeId: 'claude-acp', vaultRoot: '/work/atlas', locale: 'en', runtimeLabel: null, mcpServers: [], systemPromptAppendix: null,
    resumeLatest: false, resumeFirst: null, approvalSettleMs: 0, onWorkReceipt: undefined, onTurnStarted: undefined, captureTaskBaseline: undefined,
    turnReadOnly: undefined, turnOutlivesScreen: undefined, standsApart: false, onWorkEnded: undefined, folderHeld: false, putAway: false,
  });
  await session.start();
  expect(started, '[R-PAGE-20] a second agent beside the one that still runs').not.toHaveBeenCalled();
  expect(session.read()).toMatchObject({ status: 'error', error: 'app-closing' });
  isDown = false;
  await session.retry();
  expect(opened.mock.calls).toEqual([['mine']]);
  expect(started).not.toHaveBeenCalled();
});

it('asks which window it is only where the app went on with a conversation', async () => {
  const which = vi.fn(ownWindow);
  const nothingHeld = await reloaded([]);
  expect(await nothingHeld.lookBack(which, '/work/atlas')).toEqual({ kind: 'told', left: [] });
  expect(which, 'every screen looks back as it loads, and a runtime that names no window became its error page').not.toHaveBeenCalled();
  const oneHeld = await reloaded([left('mine')]);
  expect(await oneHeld.lookBack(which, '/work/atlas')).toMatchObject({ left: [{ conversation: 'mine' }] });
  expect(which).toHaveBeenCalled();
});
