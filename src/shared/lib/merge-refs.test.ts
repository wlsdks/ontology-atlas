import { describe, expect, it, vi } from 'vitest';

import { mergeRefs } from './merge-refs';

describe('mergeRefs', () => {
  it('mixes function and object refs', () => {
    const refCallback = vi.fn();
    const refObject = { current: null as HTMLDivElement | null };
    const node = document.createElement('div');
    mergeRefs(refCallback, refObject)(node);
    expect(refCallback).toHaveBeenCalledWith(node);
    expect(refObject.current).toBe(node);
  });

  it('skips null/undefined refs without throwing', () => {
    const refObject = { current: null as HTMLDivElement | null };
    const node = document.createElement('div');
    expect(() => mergeRefs(null, undefined, refObject)(node)).not.toThrow();
    expect(refObject.current).toBe(node);
  });

  it('propagates null on unmount to every ref', () => {
    const refObject = { current: document.createElement('div') as HTMLDivElement | null };
    mergeRefs(refObject)(null);
    expect(refObject.current).toBeNull();
  });
});
