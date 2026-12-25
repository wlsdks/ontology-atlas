// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';

import type { ConversationHeld, EndKeeps } from '@/shared/contract/conversations';
import { invokeOf } from '@/tests/helpers/fake-operations';

const native = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke, Channel: class {} }));

const left = (conversation: string, over: Partial<ConversationHeld> = {}): ConversationHeld => ({
  conversation, session: 'S1', window: 'main', runtime: 'claude-acp', vaultPath: '/work/atlas', fix: null, stands: 'waits-for-person', ...over,
});
const WANTED = { runtimeId: 'claude-acp', vaultRoot: '/work/atlas', session: null };

let ended: Array<[string, EndKeeps]>;
/** The calls of a page that was just loaded, in an app that holds these. */
async function reloaded(held: ConversationHeld[]) {
  vi.resetModules();
  ended = [];
  native.invoke.mockImplementation(invokeOf({
    agent_conversations: () => held,
    agent_end: {
      offer: ({ conversation, keeps }) => (ended.push([conversation, keeps]), { shown: null }),
      press: () => [{ kind: 'done', did: null }],
    },
  }));
  return import('./conversation-calls');
}
beforeEach(() => void native.invoke.mockReset());

it('takes the conversation the window held before the reload, with its open card, and ends the rest of that window', async () => {
  const { takeLeftBehind } = await reloaded([left('of-another-window', { window: 'second' }), left('of-a-fix', { fix: 'fix-1' }), left('mine'), left('of-codex', { runtime: 'codex-acp' })]);
  expect(await takeLeftBehind('main', WANTED), '[R-PAGE-20] a reload lost the open conversation: ask Rust with `agent_conversations`').toBe('mine');
  expect(ended.map(([conversation]) => conversation)).toEqual(['of-a-fix', 'of-codex']);
  expect(await takeLeftBehind('main', WANTED)).toBeNull();
  expect(ended).toHaveLength(2);
});

it.each([
  ['a blank one is wanted', left('mine'), null],
  ['another one was picked', left('mine'), { ...WANTED, session: 'S2' }],
  ['its program is gone', left('mine', { stands: 'no-program' }), WANTED],
  ['it is of another folder', left('mine', { vaultPath: '/work/other' }), WANTED],
])('ends it where %s', async (_, held, wanted) => {
  const { takeLeftBehind } = await reloaded([held]);
  expect(await takeLeftBehind('main', wanted)).toBeNull();
  expect(ended).toEqual([['mine', 'nothing']]);
});

it('leaves alone what this page began itself', async () => {
  const { noteHeldHere, takeLeftBehind } = await reloaded([left('mine')]);
  noteHeldHere('mine');
  expect(await takeLeftBehind('main', WANTED)).toBeNull();
  expect(ended).toEqual([]);
});
