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

/** So much of a view 1000px tall stands in a window of 1000px, or of the height given. */
const sight = (share: number, window = 1000): Sight[] => [{ isIntersecting: share > 0, intersectionRatio: share, intersectionRect: { height: share * 1000 }, rootBounds: { height: window } }];
const IN_VIEW = sight(1);
const OUT_OF_VIEW = sight(0);

function start(options: { still?: boolean; share?: number } = {}) {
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

  it('waits for the asked share of itself, and then goes on with less of it in view', () => {
    const { drawn } = start({ share: 0.5 });
    show(sight(0.2));
    vi.advanceTimersByTime(200);
    expect(drawn).toEqual([0]);
    show(IN_VIEW);
    vi.advanceTimersByTime(200);
    show(sight(0.2));
    vi.advanceTimersByTime(3000);
    expect(drawn.at(-1)).toBe(1000);
  });

  it('plays in a window too low for the asked share, once it fills most of that window', () => {
    const { drawn } = start({ share: 0.5 });
    show(sight(0.3, 450));
    vi.advanceTimersByTime(200);
    expect(drawn).toEqual([0]);
    show(sight(0.4, 450));
    vi.advanceTimersByTime(3000);
    expect(drawn.at(-1)).toBe(1000);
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

  describe('with an act a press begins', () => {
    const withAct = (still = false) => {
      const drawn: string[] = [];
      const states: PlayState[] = [];
      const scene = { total: 100, draw: (ms: number) => void drawn.push(`scene ${ms}`), acts: { allow: { total: 200, draw: (ms: number) => void drawn.push(`allow ${ms}`) } } };
      const player = playScene(scene, { view: document.body, onState: (state) => states.push(state), still });
      show(IN_VIEW);
      vi.advanceTimersByTime(1000);
      drawn.length = 0;
      return { player, drawn, states };
    };

    it('plays it once from its start, keeps it on a redraw, and then begins the scene again', () => {
      const { player, drawn, states } = withAct();
      player.act('allow');
      vi.advanceTimersByTime(1000);
      expect([drawn[0], drawn.at(-1), states.at(-1)]).toEqual(['allow 0', 'allow 200', 'resting']);
      drawn.length = 0;
      player.redraw();
      player.point({ x: 1, y: 1 });
      player.act('allow');
      vi.advanceTimersByTime(1000);
      expect(drawn).toEqual(['allow 200']);
      player.press();
      vi.advanceTimersByTime(1000);
      expect([drawn[1], drawn.at(-1)]).toEqual(['scene 0', 'scene 100']);
    });

    it('goes on where it was stopped', () => {
      const { player, drawn } = withAct();
      player.act('allow');
      vi.advanceTimersByTime(100);
      player.press();
      const stopped = drawn.at(-1);
      player.press();
      vi.advanceTimersByTime(1000);
      expect(stopped).not.toBe('allow 200');
      expect(drawn.slice(drawn.indexOf(stopped!)).filter((one) => one === 'allow 0' || one.startsWith('scene'))).toEqual([]);
      expect(drawn.at(-1)).toBe('allow 200');
    });

    it('shows only its end under reduced motion, and ignores a name the scene does not have', () => {
      const { player, drawn } = withAct(true);
      player.act('deny');
      player.act('allow');
      vi.advanceTimersByTime(1000);
      expect(drawn).toEqual(['allow 200']);
    });
  });
});
