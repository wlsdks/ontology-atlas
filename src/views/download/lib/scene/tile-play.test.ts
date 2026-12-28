// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlayState } from './scene-player';
import { playTiles } from './tile-play';

type Seen = { target: Element; isIntersecting: boolean; intersectionRatio: number };
let watch: (entries: Seen[]) => void;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(told: typeof watch) {
        watch = told;
      }
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function start(count: number, still = false) {
  /** Every draw past a tile's first frame, by tile. */
  const drawn: { tile: number; ms: number }[] = [];
  const states: PlayState[] = [];
  const tiles = Array.from({ length: count }, (_, tile) => ({ view: document.createElement('div'), scene: { total: 200, draw: (ms: number) => void drawn.push({ tile, ms }) } }));
  const player = playTiles(tiles, { still, onState: (state) => states.push(state) });
  const see = (isSeen: boolean, ...which: number[]) => watch(which.map((tile) => ({ target: tiles[tile]!.view, isIntersecting: isSeen, intersectionRatio: isSeen ? 1 : 0 })));
  const at = (tile: number) => drawn.findLast((one) => one.tile === tile)!.ms;
  return { player, drawn, states, see, at };
}

/** The most tiles that were on their way, neither at the start nor at the end, at any draw. */
function mostAtOnce(drawn: { tile: number; ms: number }[], total: number): number {
  const now = new Map<number, number>();
  return Math.max(...drawn.map(({ tile, ms }) => [...now.set(tile, ms).values()].filter((one) => one > 0 && one < total).length));
}

describe('the small scenes of the website', () => {
  it('play in the page’s order once they are seen, three at a time, and rest', () => {
    const { drawn, states, see } = start(5);
    vi.advanceTimersByTime(500);
    expect(drawn.every(({ ms }) => ms === 0)).toBe(true);
    see(true, 4, 3, 2, 1, 0);
    vi.advanceTimersByTime(5000);
    expect(mostAtOnce(drawn, 200)).toBe(3);
    expect(drawn.filter(({ ms }) => ms === 200).map(({ tile }) => tile)).toEqual([0, 1, 2, 3, 4]);
    expect(states).toEqual(['ready', 'playing', 'resting']);
  });

  it('give their turn away out of sight and go on where they were', () => {
    const { see, at } = start(3);
    see(true, 0, 1);
    vi.advanceTimersByTime(100);
    see(false, 0, 1);
    see(true, 2);
    const [first] = [at(0)];
    vi.advanceTimersByTime(1000);
    expect([at(0), at(2)]).toEqual([first, 200]);
    see(true, 0);
    vi.advanceTimersByTime(1000);
    expect(at(0)).toBe(200);
  });

  it('stop, go on and play again with one control', () => {
    const { player, drawn, states, see, at } = start(3);
    see(true, 0, 1, 2);
    vi.advanceTimersByTime(100);
    player.press();
    const stopped = at(0);
    vi.advanceTimersByTime(1000);
    expect([at(0), states.at(-1)]).toEqual([stopped, 'ready']);
    player.press();
    vi.advanceTimersByTime(2000);
    expect(states.at(-1)).toBe('resting');
    drawn.length = 0;
    player.press();
    vi.advanceTimersByTime(2000);
    expect(mostAtOnce(drawn, 200)).toBe(3);
    expect([at(0), at(2), states.at(-1)]).toEqual([200, 200, 'resting']);
  });

  it('play again what is in sight when one out of sight never played', () => {
    const { player, drawn, states, see, at } = start(3);
    see(true, 1, 2);
    vi.advanceTimersByTime(1000);
    expect(states.at(-1)).toBe('ready');
    drawn.length = 0;
    player.press();
    vi.advanceTimersByTime(100);
    expect(at(1)).toBeLessThan(200);
    vi.advanceTimersByTime(1000);
    expect(drawn.some(({ tile }) => tile === 0)).toBe(false);
    expect([at(1), at(2)]).toEqual([200, 200]);
  });

  it('leave one out of sight at its end when the others play again', () => {
    const { player, drawn, states, see, at } = start(3);
    see(true, 0, 1, 2);
    vi.advanceTimersByTime(1000);
    see(false, 0);
    drawn.length = 0;
    player.press();
    vi.advanceTimersByTime(1000);
    expect(drawn.some(({ tile }) => tile === 0)).toBe(false);
    expect([at(1), at(2), states.at(-1)]).toEqual([200, 200, 'resting']);
  });

  it('show only their last frames under reduced motion', () => {
    const { drawn, states, see } = start(2, true);
    see(true, 0, 1);
    vi.advanceTimersByTime(1000);
    expect(drawn).toEqual([{ tile: 0, ms: 200 }, { tile: 1, ms: 200 }]);
    expect(states).toEqual(['resting']);
  });
});
