import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { PanelPress } from '@/widgets/agent-talk-panel';

import { usePanelMove } from './use-panel-move';

/** What stands of a movement that ended with `fill: forwards` until it is cancelled. */
const movements: { hides: boolean; isCancelled: boolean }[] = [];
const isHidden = () => movements.some(({ hides, isCancelled }) => hides && !isCancelled);

const element = document.createElement('div');
beforeEach(() => {
  movements.length = 0;
  vi.stubGlobal('DOMMatrixReadOnly', class { m41 = 0; });
  element.animate = vi.fn((_frames, options: KeyframeAnimationOptions) => {
    const movement = { hides: options.fill === 'forwards', isCancelled: false };
    movements.push(movement);
    return { playState: 'finished', cancel: () => { movement.isCancelled = true; } } as unknown as Animation;
  });
});
afterEach(() => vi.unstubAllGlobals());

const panelOf = () => ({ element, width: 512 });
const onMoves = vi.fn();
const onAPage = (isOpen: boolean, { onArrival = isOpen, press = 'cuts' as PanelPress } = {}) =>
  renderHook((props: { isOpen: boolean }) => usePanelMove({
    screens: { wasOpenOnArrival: () => onArrival, takePress: () => press }, isOnShow: true, width: 512, moruRef: { current: null }, onMoves, panelOf, ...props,
  }), { initialProps: { isOpen } });

const hideAndLeave = () => {
  const { rerender, unmount } = onAPage(true);
  rerender({ isOpen: false });
  expect(isHidden()).toBe(true);
  unmount();
};

it('shows a panel that is open as its page comes back, though it was hidden when the page was left', () => {
  hideAndLeave();
  onAPage(true);
  expect(isHidden()).toBe(false);
});

it('shows a panel that opens standing, though it was hidden last', () => {
  hideAndLeave();
  onAPage(false, { press: 'stands' }).rerender({ isOpen: true });
  expect(isHidden()).toBe(false);
});

it('keeps a hidden panel hidden as its page comes back', () => {
  hideAndLeave();
  onAPage(false);
  expect(isHidden()).toBe(true);
});
