import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { CardSlot } from './CardSlot';

const HEIGHTS: Record<string, number> = { offered: 212, reading: 40, stopped: 192 };
type Played = { frames: Keyframe[]; cancel: ReturnType<typeof vi.fn> };
const rooms: Played[] = [];
let drawnPx = 0;

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get(this: HTMLElement) { return HEIGHTS[this.textContent ?? ''] ?? 0; } });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ height: drawnPx }) as DOMRect);
  HTMLElement.prototype.animate = function animate(frames) {
    const played = { frames: frames as Keyframe[], cancel: vi.fn(), playState: 'running' };
    if ('height' in played.frames[0]!) rooms.push(played);
    return played as unknown as Animation;
  };
});
afterEach(() => {
  rooms.length = 0;
  vi.restoreAllMocks();
});

const slot = (shows: string | null) => <CardSlot shows={shows}>{shows}</CardSlot>;
const travel = () => rooms.map(({ frames }) => frames.map(({ height }) => height));

it('stands still as it first shows, then takes the next height from the one drawn now', () => {
  const { rerender } = render(slot('offered'));
  expect(travel()).toEqual([]);
  rerender(slot('reading'));
  expect(travel()).toEqual([['212px', '40px']]);
  drawnPx = 120;
  rerender(slot('stopped'));
  expect(travel()[1], 'a change under way goes on from where it is').toEqual(['120px', '192px']);
  expect(rooms[0]!.cancel).toHaveBeenCalled();
});

it('keeps the card that left out of reach while it fades', () => {
  const { rerender } = render(slot('offered'));
  rerender(slot('reading'));
  expect(screen.getByText('offered').inert).toBe(true);
  expect(screen.getByText('offered').getAttribute('aria-hidden')).toBe('true');
  rerender(slot(null));
  expect(travel().at(-1)?.[1]).toBe('0px');
});
