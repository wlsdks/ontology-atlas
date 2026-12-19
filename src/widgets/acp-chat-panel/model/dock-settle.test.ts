import { describe, expect, it } from 'vitest';
import { dockReflowRunning } from './dock-settle';

function frameWith(animations: Array<{ transitionProperty?: string }>): Element {
  return { getAnimations: () => animations } as unknown as Element;
}

describe('dockReflowRunning', () => {
  it('says a transitionend will come only while the width itself is transitioning', () => {
    expect(dockReflowRunning(frameWith([{ transitionProperty: 'width' }]))).toBe(true);
    expect(dockReflowRunning(frameWith([{ transitionProperty: 'opacity' }]))).toBe(false);
    expect(dockReflowRunning(frameWith([]))).toBe(false);
  });

  it('counts a dock it cannot read as landed, so the session never waits on it', () => {
    expect(dockReflowRunning(null)).toBe(false);
    expect(dockReflowRunning({} as Element)).toBe(false);
  });
});
