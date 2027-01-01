import { renderHook } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { useClaimAge } from './use-claim-age';

beforeEach(() => void vi.useFakeTimers({ now: new Date(2026, 11, 29, 15) }));
afterEach(() => void vi.useRealTimers());

it.each([
  ['2026-12-29', 'today'],
  ['2026-12-31', 'in 2 days'],
  ['2026-12-26', '3 days ago'],
  ['2026-11-12', '6 weeks ago'],
  ['2026-10-20', '2 months ago'],
  ['2025-06-01', '18 months ago'],
  ['2024-06-01', '3 years ago'],
])('%s is told as time that has passed: %s', (day, words) => {
  const { result } = renderHook(() => useClaimAge(), { wrapper: ({ children }) => <IntlProvider locale="en" messages={{}} timeZone="UTC">{children}</IntlProvider> });
  expect(result.current(day)).toBe(words);
});
