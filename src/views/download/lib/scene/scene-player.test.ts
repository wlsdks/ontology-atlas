// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { playScene, type PlayState } from './scene-player';

type Sight = { isIntersecting: boolean; intersectionRatio: number; intersectionRect: { height: number }; rootBounds: { height: number } };
type Watch = (entries: Sight[]) => void;
let show: Watch;
const disconnect = vi.fn();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(watch: Watch) {
        show = watch;
      }
      observe() {}
      disconnect = disconnect;
    },
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A stage 500 high on a screen 800 high, so much of it seen. */
const sight = (ratio: number, height = 500): Sight[] => [{ isIntersecting: ratio > 0, intersectionRatio: ratio, intersectionRect: { height: ratio * height }, rootBounds: { height: 800 } }];
const IN_VIEW = sight(1);
const OUT_OF_VIEW = sight(0);

function start(options: { still?: boolean } = {}) {
  const drawn: number[] = [];
  const states: PlayState[] = [];
  const destroy = vi.fn();
  const player = playScene({ total: 1000, draw: (ms) => drawn.push(ms), destroy }, { view: document.body, onState: (state) => states.push(state), still: false, ...options });
  return { player, drawn, states, destroy };
}

describe('a website scene', () => {
  it('stands on its first frame until it is seen, plays once and rests on the last', () => {
    const { drawn, states } = start();
    vi.advanceTimersByTime(500);
    expect(drawn).toEqual([0]);
    show(IN_VIEW);
    vi.advanceTimersByTime(3000);
    expect(drawn.at(-1)).toBe(1000);
    expect(states).toEqual(['ready', 'playing', 'resting']);
    const frames = drawn.length;
    show(OUT_OF_VIEW);
    show(IN_VIEW);
    vi.advanceTimersByTime(3000);
    expect(drawn).toHaveLength(frames);
  });

  it('waits while only its top shows, and begins on a stage taller than the screen', () => {
    const phone = start();
    show(sight(0.3));
    vi.advanceTimersByTime(500);
    expect(phone.drawn).toEqual([0]);
    show(sight(0.6));
    expect(phone.states.at(-1)).toBe('playing');
    const tall = start();
    show(sight(0.4, 2000));
    expect(tall.states.at(-1)).toBe('playing');
  });

  it('stops out of sight and goes on where it was, unless a hand stopped it', () => {
    const { player, drawn, states } = start();
    show(IN_VIEW);
    vi.advanceTimersByTime(300);
    show(OUT_OF_VIEW);
    const stoppedAt = drawn.at(-1)!;
    vi.advanceTimersByTime(3000);
    expect(drawn.at(-1)).toBe(stoppedAt);
    show(IN_VIEW);
    vi.advanceTimersByTime(48);
    expect(drawn.at(-1)).toBeGreaterThan(stoppedAt);
    expect(drawn.at(-1)).toBeLessThan(stoppedAt + 100);
    player.press();
    show(OUT_OF_VIEW);
    show(IN_VIEW);
    vi.advanceTimersByTime(3000);
    expect(states.at(-1)).toBe('ready');
    expect(drawn.at(-1)).toBeLessThan(1000);
  });

  it('plays again from the start when pressed at rest', () => {
    const { player, drawn } = start();
    show(IN_VIEW);
    vi.advanceTimersByTime(3000);
    drawn.length = 0;
    player.press();
    vi.advanceTimersByTime(3000);
    expect(drawn[0]).toBe(0);
    expect(drawn.at(-1)).toBe(1000);
  });

  it('shows only the last frame under reduced motion, and plays when asked', () => {
    const { player, drawn, states } = start({ still: true });
    show(IN_VIEW);
    vi.advanceTimersByTime(3000);
    expect(drawn).toEqual([1000]);
    expect(states).toEqual(['resting']);
    player.press();
    vi.advanceTimersByTime(48);
    expect(states.at(-1)).toBe('playing');
  });

  it('holds one instant, and frees everything', () => {
    const { player, drawn, destroy } = start();
    show(IN_VIEW);
    player.hold(420);
    vi.advanceTimersByTime(500);
    expect(drawn.at(-1)).toBe(420);
    player.press();
    player.destroy();
    const frames = drawn.length;
    vi.advanceTimersByTime(500);
    expect(drawn).toHaveLength(frames);
    expect(destroy).toHaveBeenCalledOnce();
    expect(disconnect).toHaveBeenCalled();
  });

  it('answers the pointer only at rest, eases it in and out, and then draws no more', () => {
    const drawn: { ms: number; k: number | undefined }[] = [];
    const player = playScene({ total: 100, draw: (ms, pointer) => drawn.push({ ms, k: pointer?.k }) }, { view: document.body, onState: () => {}, still: false });
    show(IN_VIEW);
    player.point({ x: 10, y: 10 });
    vi.advanceTimersByTime(500);
    expect(drawn.every(({ k }) => k === undefined)).toBe(true);

    drawn.length = 0;
    player.point({ x: 10, y: 10 });
    vi.advanceTimersByTime(3000);
    expect(drawn.at(-1)).toEqual({ ms: 100, k: 1 });
    const steps = drawn.map(({ k }, frame) => Math.abs((k ?? 0) - (drawn[frame - 1]?.k ?? 0)));
    expect(Math.max(...steps)).toBeLessThan(0.15);
    expect(drawn.map(({ k }) => k ?? 0).filter((k) => k < 0 || k > 1.02)).toEqual([]);

    player.point(null);
    vi.advanceTimersByTime(3000);
    expect(drawn.at(-1)).toEqual({ ms: 100, k: undefined });
    const frames = drawn.length;
    vi.advanceTimersByTime(3000);
    expect(drawn).toHaveLength(frames);
  });

  it('does not answer the pointer under reduced motion', () => {
    const { player, drawn } = start({ still: true });
    player.point({ x: 1, y: 1 });
    vi.advanceTimersByTime(500);
    expect(drawn).toEqual([1000]);
  });
});
