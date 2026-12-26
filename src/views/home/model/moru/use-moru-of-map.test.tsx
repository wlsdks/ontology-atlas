import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

import { createTalkScreens, TalkContext, type AppTalk } from '@/widgets/acp-chat-panel';
import { talkOffer } from '@/tests/helpers/talk-offer';

import { useMoruOfMap } from './use-moru-of-map';

const fix = vi.hoisted(() => ({ hide: vi.fn() }));
vi.mock('@/features/workarounds-fix', () => ({ hideSeatedFix: fix.hide }));
beforeEach(() => fix.hide.mockClear());

function onMap(isPanelOpen: boolean) {
  const screens = createTalkScreens();
  const talk = { folder: '/work', doors: {}, runtimes: {}, screens } as unknown as AppTalk;
  const showTalk = vi.fn();
  const hideTalk = vi.fn();
  const { result } = renderHook(() => useMoruOfMap({
    isPanelOpen, isRightTaken: false, restoreKnown: true, vaultStatus: 'ready', agentDockTouchedRef: { current: false }, topologyAgentOrchestration: { showTalk, hideTalk },
  }), { wrapper: ({ children }) => <TalkContext.Provider value={talk}>{children}</TalkContext.Provider> });
  screens.show({ offer: talkOffer('/work', { isPanelOpen, toggle: result.current.toggle }), doors: talk.doors, runtimes: talk.runtimes });
  return { result, showTalk, hideTalk };
}

it('opens the talk he stands for, not the fix seated before', () => {
  const { result, showTalk } = onMap(false);
  act(() => result.current.press());
  expect(fix.hide).toHaveBeenCalledOnce();
  expect(showTalk).toHaveBeenCalledOnce();
});

it('by the key hides a seated fix too, as the header does', () => {
  const { result, hideTalk } = onMap(true);
  act(() => result.current.toggleByKey());
  expect(fix.hide).toHaveBeenCalledOnce();
  expect(hideTalk).toHaveBeenCalledOnce();
});
