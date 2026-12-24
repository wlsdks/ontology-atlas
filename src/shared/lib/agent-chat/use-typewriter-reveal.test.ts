import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { REVEAL_STEP_MS, useTypewriterReveal } from './use-typewriter-reveal';

let frames: Array<() => void> = [];
let now = 0;

function runFrames(count: number, frameMs = REVEAL_STEP_MS) {
  for (let i = 0; i < count; i += 1) {
    now += frameMs;
    const queued = frames;
    frames = [];
    act(() => {
      for (const frame of queued) frame();
    });
  }
}

beforeEach(() => {
  frames = [];
  now = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.push(() => callback(now));
    return frames.length;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('typewriter reveal shows text as it was written, not as it arrived', () => {
  it('reveals gradually while streaming and shows everything at the end', () => {
    const hook = renderHook(({ text }) => useTypewriterReveal(text, true), {
      initialProps: { text: '안녕하세요 반갑습니다' },
    });

    expect(hook.result.current, 'nothing shows before the first frame').toBe('');
    runFrames(1);
    const afterOne = hook.result.current;
    expect(afterOne.length).toBeGreaterThan(0);
    expect(afterOne.length, 'dumping everything in one frame would make the text pop in at once').toBeLessThan(
      '안녕하세요 반갑습니다'.length,
    );

    runFrames(30);
    expect(hook.result.current).toBe('안녕하세요 반갑습니다');
  });

  it('a letter stored as two halves, such as an emoji, never comes out as half of itself', () => {
    const text = '가🔎나🧭다🗺라';
    const hook = renderHook(() => useTypewriterReveal(text, true));
    const shown = new Set<string>();
    while (hook.result.current !== text && shown.size < 50) {
      runFrames(1);
      shown.add(hook.result.current);
    }
    expect(shown.size, 'one letter at a time').toBe(Array.from(text).length);
    for (const frame of shown) expect(frame.isWellFormed(), frame).toBe(true);
  });

  it('when the turn ends the full text shows without animation, so a finished conversation is never left half shown', () => {
    const hook = renderHook(({ streaming }) => useTypewriterReveal('완성된 답변입니다', streaming), {
      initialProps: { streaming: true },
    });
    runFrames(1);
    expect(hook.result.current.length).toBeLessThan('완성된 답변입니다'.length);

    hook.rerender({ streaming: false });
    expect(
      hook.result.current,
      'waiting for more frames after the turn ends would leave a finished answer cut off',
    ).toBe('완성된 답변입니다');
  });

  it('a late large chunk does not lag behind, since the remaining amount sets the speed', () => {
    const hook = renderHook(({ text }) => useTypewriterReveal(text, true), {
      initialProps: { text: 'a'.repeat(20) },
    });
    runFrames(2);
    const beforeBurst = hook.result.current.length;

    hook.rerender({ text: 'a'.repeat(2000) });
    runFrames(2);
    const afterBurst = hook.result.current.length - beforeBurst;
    expect(
      afterBurst,
      'if the stride does not come from the remaining amount, 2000 characters crawl out one at a time',
    ).toBeGreaterThan(beforeBurst);
  });

  it('when not streaming, the full text shows from the first render', () => {
    const hook = renderHook(() => useTypewriterReveal('지난 턴의 답', false));
    expect(hook.result.current).toBe('지난 턴의 답');
    expect(frames, 'a frame was scheduled although there is nothing to animate').toHaveLength(0);
  });

  it('a display of 120 Hz draws no more steps than one of 30, so each step parses the answer only that often', () => {
    let draws = 0;
    renderHook(() => {
      draws += 1;
      return useTypewriterReveal('a'.repeat(4000), true);
    });
    const before = draws;
    runFrames(12, 8);
    expect(draws - before).toBeLessThanOrEqual(Math.ceil((12 * 8) / REVEAL_STEP_MS));
    expect(draws - before).toBeGreaterThan(0);
  });

  it('a panel put away shows all that arrived without a frame, and types none of it again on return', () => {
    const hook = renderHook(({ text, seen }) => useTypewriterReveal(text, true, seen), {
      initialProps: { text: 'a'.repeat(100), seen: false },
    });
    expect(hook.result.current).toBe('a'.repeat(100));
    expect(frames, 'a frame was asked for although nobody sees the panel').toHaveLength(0);

    hook.rerender({ text: 'a'.repeat(100), seen: true });
    expect(hook.result.current).toBe('a'.repeat(100));
    hook.rerender({ text: `${'a'.repeat(100)}bcd`, seen: true });
    expect(hook.result.current).toBe('a'.repeat(100));
    runFrames(10);
    expect(hook.result.current).toBe(`${'a'.repeat(100)}bcd`);
  });
});
