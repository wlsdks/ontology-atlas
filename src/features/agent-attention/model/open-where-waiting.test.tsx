import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AppAddress } from '@/shared/lib/navigation/app-address';

import { chatWaits } from './chat-waits';
import { useOpenWhereWaiting } from './open-where-waiting';

const MAP: AppAddress = { to: '/$locale/topology/' };
const LIBRARY: AppAddress = { to: '/$locale/library/' };

afterEach(() => chatWaits.reset());

function arrive(folderRoot: string | null, door: AppAddress) {
  const open = vi.fn();
  const hook = renderHook(({ root }) => useOpenWhereWaiting(root, door, open), { initialProps: { root: folderRoot } });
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
});
