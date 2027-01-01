import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { endingLosesWords } from '@/shared/lib/navigation/unsaved-text';
import { createChatDraftStore, forgetChatDraft } from './chat-drafts';
import { useMessageBox } from './use-message-box';

const SHOP = 'map:/work/shop';
const HALF = 'Which parts of checkout';
const FIND_X = { text: 'Find x.', nonce: 1 };

describe('the message box of a chat panel', () => {
  afterEach(() => forgetChatDraft(SHOP));

  it('asks nothing at a quit about words the folder keeps, and asks about those of a store that ends with its panel', () => {
    for (const [dock, asks] of [['map:/work/kept', false], [null, true]] as const) {
      const draftStore = createChatDraftStore(dock);
      const { result, unmount } = renderHook(() => useMessageBox({ draftStore }));
      act(() => result.current.setDraft('Name the test'));
      expect(endingLosesWords(), String(dock)).toBe(asks);
      act(() => result.current.setDraft(''));
      unmount();
    }
  });

  it('counts words the person typed as theirs, so quitting asks, and not a request the app seated', () => {
    const { result, rerender, unmount } = renderHook((props: Parameters<typeof useMessageBox>[0]) => useMessageBox(props), { initialProps: { prefillRequest: FIND_X } });
    expect(result.current.box.draft).toBe('Find x.');
    expect(endingLosesWords()).toBe(false);
    act(() => result.current.setDraft('Find x. And test it.'));
    expect(endingLosesWords()).toBe(true);
    act(() => result.current.setDraft(''));
    rerender({ prefillRequest: FIND_X });
    expect(result.current.box.draft, 'one hand-over goes in once').toBe('');
    expect(endingLosesWords()).toBe(false);
    act(() => result.current.setDraft(HALF));
    unmount();
    expect(endingLosesWords()).toBe(false);
  });

  it('leaves the words of the dock alone while out of sight, and shows them once it is open', () => {
    const draftStore = createChatDraftStore(SHOP);
    const other = renderHook(() => useMessageBox({ draftStore }));
    const hidden = renderHook((props: { shownAt: string | null }) => useMessageBox({ draftStore, prefillRequest: FIND_X, ...props }), { initialProps: { shownAt: null as string | null } });
    act(() => other.result.current.setDraft(HALF));
    expect(hidden.result.current.box.draft).toBe('');
    hidden.rerender({ shownAt: null });
    expect(createChatDraftStore(SHOP).read().box.draft).toBe(HALF);
    other.unmount();
    hidden.rerender({ shownAt: '/work/shop' });
    expect(hidden.result.current.box).toMatchObject({ draft: 'Find x.', aside: HALF });
    expect(createChatDraftStore(SHOP).read().box.draft).toBe(HALF);
  });

  it('ends a request with the store of its screen and keeps what the person added to it', () => {
    const { result, rerender } = renderHook((props: Parameters<typeof useMessageBox>[0]) => useMessageBox(props), { initialProps: { draftStore: createChatDraftStore(SHOP), prefillRequest: FIND_X } });
    act(() => result.current.setDraft('Find x. And test it.'));
    rerender({ draftStore: createChatDraftStore(SHOP), prefillRequest: null } as never);
    expect(result.current.box).toMatchObject({ draft: 'And test it.', request: null });
  });
});
