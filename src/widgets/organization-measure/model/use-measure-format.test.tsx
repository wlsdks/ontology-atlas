import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { expect, it } from 'vitest';

import { useMeasureFormat } from './use-measure-format';

it.each([
  ['en', 'Dec 19, 2026'],
  ['ko', '2026년 12월 19일'],
  ['ja', '2026年12月19日'],
  ['zh', '2026年12月19日'],
])('writes a measured day in %s so a word can follow it in a sentence', (locale, day) => {
  const wrapper = ({ children }: { children: ReactNode }) => <IntlProvider locale={locale} messages={{}}>{children}</IntlProvider>;
  expect(renderHook(() => useMeasureFormat(), { wrapper }).result.current.date('2026-12-19')).toBe(day);
});
