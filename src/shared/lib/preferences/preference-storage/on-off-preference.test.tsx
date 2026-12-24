import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import { onOffPreference } from './on-off-preference';

const sound = onOffPreference('atlas.probe.sound', true);

afterEach(() => window.localStorage.clear());

it('keeps a choice under its key, tells its readers, and forgets the choice on a reset', () => {
  const { result } = renderHook(() => sound.use());
  expect(result.current).toBe(true);
  act(() => sound.write(false));
  expect(result.current).toBe(false);
  expect(window.localStorage.getItem('atlas.probe.sound')).toBe('off');
  act(() => sound.reset());
  expect(result.current).toBe(true);
  expect(window.localStorage.getItem('atlas.probe.sound')).toBeNull();
});
