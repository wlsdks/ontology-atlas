import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import type { OutsideLensOnPage } from './use-outside-lens';
import { useOutsideLensDoor } from './use-outside-lens-door';

const door = (start: { routeLens: 'outside' | null; vaultRoot?: string | null }) => {
  const setRouteState = vi.fn();
  return { setRouteState, ...renderHook((props: typeof start) => useOutsideLensDoor({ vaultRoot: '/map', ...props, setRouteState }), { initialProps: start }) };
};

it('asks for the code of the lens once it opens, and keeps it after', () => {
  const { result, rerender } = door({ routeLens: null });
  expect(result.current.isBrought).toBe(false);
  rerender({ routeLens: 'outside' });
  expect(result.current.isBrought).toBe(true);
  rerender({ routeLens: null });
  expect(result.current.isBrought).toBe(true);
});

it('gives the map nothing of a lens that is closed, from the moment it closes', () => {
  const onPage = { onMap: { ask: 'outside' }, selectConcept: () => true } as unknown as OutsideLensOnPage;
  const { result, rerender } = door({ routeLens: 'outside' });
  act(() => result.current.hearPage(onPage));
  expect(result.current.onPage).toEqual(onPage);
  rerender({ routeLens: null });
  expect(result.current.onPage.onMap).toBeNull();
  expect(result.current.onPage.selectConcept('a')).toBe(false);
});

it('stays shut without an open folder, whatever the address says', () => {
  const { result } = door({ routeLens: 'outside', vaultRoot: null });
  expect(result.current).toMatchObject({ isOpen: false, isOffered: false, isBrought: false });
});
