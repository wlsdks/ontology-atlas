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
  conversation, session: 'S1', window: 'main', runtime: 'claude-acp', vaultPath: '/work/atlas', fix: null, stands: 'waits-for-person', ...over,
});
const WANTED = { runtimeId: 'claude-acp', vaultRoot: '/work/atlas', session: null };
const NONE = { kind: 'told', conversation: null };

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
  const { takeLeftBehind } = await reloaded([left('of-another-window', { window: 'second' }), left('of-a-fix', { fix: 'fix-1' }), left('mine'), left('of-codex', { runtime: 'codex-acp' })]);
  expect(await takeLeftBehind('main', WANTED), '[R-PAGE-20] a reload lost the open conversation: ask Rust with `agent_conversations`').toEqual({ kind: 'told', conversation: 'mine' });
  expect(ended.map(([conversation]) => conversation)).toEqual(['of-a-fix', 'of-codex']);
  expect(await takeLeftBehind('main', WANTED)).toEqual(NONE);
  expect(ended).toHaveLength(2);
});

it.each([
  ['a blank one is wanted', left('mine'), null],
  ['another one was picked', left('mine'), { ...WANTED, session: 'S2' }],
  ['its program is gone', left('mine', { stands: 'no-program' }), WANTED],
  ['it is of another folder', left('mine', { vaultPath: '/work/other' }), WANTED],
])('ends it where %s', async (_, held, wanted) => {
  const { takeLeftBehind } = await reloaded([held]);
  expect(await takeLeftBehind('main', wanted)).toEqual(NONE);
  expect(ended).toEqual([['mine', 'nothing']]);
});

it('forces the end of none that goes on: nobody pressed End', async () => {
  const { takeLeftBehind } = await reloaded([left('mine')], [{ kind: 'unknown' }]);
  expect(await takeLeftBehind('main', null)).toEqual(NONE);
  expect(ended, '[R-LIFE-8] ended at once, though nobody pressed End').toEqual([['mine', 'nothing']]);
});

it('leaves alone what this page began itself', async () => {
  const { noteHeldHere, takeLeftBehind } = await reloaded([left('mine')]);
  noteHeldHere('mine');
  expect(await takeLeftBehind('main', WANTED)).toEqual(NONE);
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
