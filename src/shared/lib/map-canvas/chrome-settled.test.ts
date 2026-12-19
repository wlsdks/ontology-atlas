// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import { whenChromeSettles } from './chrome-settled';

function animation(endTime: number) {
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => { finish = resolve; });
  return {
    value: { playState: 'running', effect: { getComputedTiming: () => ({ endTime }) }, finished } as unknown as Animation,
    finish,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, 'getAnimations');
});

describe('whenChromeSettles', () => {
  it('measures once the chrome moving now has finished, however long it takes, and not before', async () => {
    const slide = animation(450);
    const pulse = animation(Infinity);
    Object.defineProperty(document, 'getAnimations', { configurable: true, value: () => [slide.value, pulse.value] });
    const measured = vi.fn();
    whenChromeSettles(measured);
    await Promise.resolve();
    expect(measured).not.toHaveBeenCalled();
    slide.finish();
    await vi.waitFor(() => expect(measured).toHaveBeenCalledOnce());
  });

  it('measures at once when nothing moves, and not at all once cancelled', async () => {
    Object.defineProperty(document, 'getAnimations', { configurable: true, value: () => [] });
    const measured = vi.fn();
    whenChromeSettles(measured);
    const cancelled = vi.fn();
    whenChromeSettles(cancelled)();
    await vi.waitFor(() => expect(measured).toHaveBeenCalledOnce());
    expect(cancelled).not.toHaveBeenCalled();
  });
});
