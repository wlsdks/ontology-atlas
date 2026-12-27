import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AppAddress } from '@/shared/lib/navigation/app-address';

import { chatWaits } from './chat-waits';
import { askForConversation, conversationOpened, useOpenWhereWaiting } from './open-where-waiting';

const MAP: AppAddress = { to: '/$locale/topology/' };
const LIBRARY: AppAddress = { to: '/$locale/library/' };

afterEach(() => chatWaits.reset());

function arrive(folderRoot: string | null, door: AppAddress) {
  const open = vi.fn();
  const hook = renderHook(({ root }) => useOpenWhereWaiting(root, door, open, false), { initialProps: { root: folderRoot } });
  return { open, hook };
}

describe('useOpenWhereWaiting', () => {
  it("opens a screen's conversation once when a card of this folder waits behind its door", () => {
    chatWaits.open('s:1', { agent: 'Claude', folderName: 'shop', folderRoot: '/shop', since: 1, door: MAP });
    const { open, hook } = arrive(null, MAP);
    expect(open).not.toHaveBeenCalled();
    hook.rerender({ root: '/shop' });
    hook.rerender({ root: '/shop' });
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("leaves the dock closed for another folder's card or another screen's", () => {
    chatWaits.open('s:1', { agent: 'Claude', folderName: 'shop', folderRoot: '/shop', since: 1, door: MAP });
    expect(arrive('/other', MAP).open).not.toHaveBeenCalled();
    expect(arrive('/shop', LIBRARY).open).not.toHaveBeenCalled();
  });

  it('opens for a press that asks for the conversation, on arrival and where its screen is on show', () => {
    askForConversation(MAP);
    expect(arrive('/asked', MAP).open).toHaveBeenCalledOnce();
    conversationOpened(MAP);
    const { open } = arrive('/shown', MAP);
    expect(open).not.toHaveBeenCalled();
    askForConversation(LIBRARY);
    expect(open).not.toHaveBeenCalled();
    askForConversation(MAP);
    expect(open).toHaveBeenCalledOnce();
    conversationOpened(MAP);
  });

  describe('a dock that its screen remembers', () => {
    const FOLDER = { left: '/left', closed: '/closed' };
    const visit = (root: string, isOpen: boolean) => {
      const open = vi.fn();
      const view = renderHook((shown: { root: string | null; isOpen: boolean | undefined }) => useOpenWhereWaiting(shown.root, MAP, open, shown.isOpen), {
        initialProps: { root, isOpen } as { root: string | null; isOpen: boolean | undefined },
      });
      return { ...view, open };
    };

    it('opens again where it was left open, and not where the person closed it', () => {
      visit(FOLDER.left, true).unmount();
      const closing = visit(FOLDER.closed, true);
      closing.rerender({ root: FOLDER.closed, isOpen: false });
      closing.unmount();
      expect(visit(FOLDER.left, false).open.mock.calls).toEqual([['leftOpen']]);
      expect(visit(FOLDER.closed, false).open).not.toHaveBeenCalled();
    });

    it('stays closed under a waiting card while something else holds it, until a press asks for the conversation', () => {
      const visitHeld = (isOpen: boolean) => {
        const open = vi.fn();
        return { ...renderHook((shown: { isOpen: boolean }) => useOpenWhereWaiting('/held', MAP, open, shown.isOpen, true), { initialProps: { isOpen } }), open };
      };
      const closing = visitHeld(true);
      closing.rerender({ isOpen: false });
      closing.unmount();
      chatWaits.open('s:1', { agent: 'Claude', folderName: 'held', folderRoot: '/held', since: 1, door: MAP });
      const kept = visitHeld(false);
      kept.unmount();
      expect(kept.open).not.toHaveBeenCalled();
      askForConversation(MAP);
      expect(visitHeld(false).open.mock.calls).toEqual([['waits']]);
    });

    it('keeps each folder’s own, also while the app keeps it closed for a moment', () => {
      const view = visit('/one', true);
      view.rerender({ root: '/one', isOpen: undefined });
      view.rerender({ root: '/two', isOpen: true });
      view.rerender({ root: '/two', isOpen: false });
      view.unmount();
      expect(visit('/one', false).open).toHaveBeenCalledOnce();
      expect(visit('/two', false).open).not.toHaveBeenCalled();
    });
  });
});
