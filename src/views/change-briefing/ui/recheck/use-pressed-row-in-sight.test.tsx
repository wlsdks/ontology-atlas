import { fireEvent, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { usePressedRowInSight } from './use-pressed-row-in-sight';

let grows: (() => void) | null = null;
const intoView = vi.fn();

class HeldResizeObserver {
  private readonly told: () => void;
  constructor(told: () => void) { this.told = told; }
  observe() { grows = this.told; }
  unobserve() {}
  disconnect() { grows = null; }
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', HeldResizeObserver);
  Element.prototype.scrollIntoView = intoView;
  intoView.mockClear();
  grows = null;
});
afterEach(() => vi.unstubAllGlobals());

function listWithChosenRow() {
  const list = document.createElement('div');
  list.innerHTML = '<div data-testid="recheck-row"></div><div data-testid="recheck-row" data-selected="true"></div>';
  return list;
}

it('brings the chosen row in sight each time what it opened makes the list taller', () => {
  const list = listWithChosenRow();
  const { result } = renderHook(() => usePressedRowInSight({ current: list }));
  result.current();
  grows?.();
  grows?.();
  expect(intoView).toHaveBeenCalledTimes(2);
  expect(intoView.mock.contexts[0]).toBe(list.lastElementChild);
});

it.each([['scrolls', fireEvent.wheel], ['presses', fireEvent.pointerDown], ['types', fireEvent.keyDown]])('leaves the list alone once the person %s', (_, act) => {
  const { result } = renderHook(() => usePressedRowInSight({ current: listWithChosenRow() }));
  result.current();
  expect(grows).not.toBeNull();
  act(window);
  expect(grows).toBeNull();
});

it('stops with the screen', () => {
  const { result, unmount } = renderHook(() => usePressedRowInSight({ current: listWithChosenRow() }));
  result.current();
  unmount();
  expect(grows).toBeNull();
});
