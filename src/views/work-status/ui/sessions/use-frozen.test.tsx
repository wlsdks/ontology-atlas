import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { useFrozen } from './use-frozen';

const setVisibility = (state: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
};
afterEach(() => setVisibility('visible'));

describe('useFrozen', () => {
  it('keeps nothing while the page is hidden, however long it was asked to', () => {
    const { result, rerender } = renderHook(({ value }) => useFrozen(value, true)[0], { initialProps: { value: 'a step' } });
    rerender({ value: 'a newer step' });
    expect(result.current).toBe('a step');
    setVisibility('hidden');
    rerender({ value: 'forgotten' });
    setVisibility('visible');
    rerender({ value: 'read again' });
    expect(result.current).toBe('forgotten');
  });
});
