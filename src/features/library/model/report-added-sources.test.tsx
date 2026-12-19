import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider, useTranslations } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import ko from '../../../../messages/ko.json';
import { reportAddSourcesFailure } from './report-added-sources';

const reasons = ko.library.drop.failureReasons;

/** The toast of a Korean screen. */
function shown(report: (toasts: Parameters<typeof reportAddSourcesFailure>[1]) => void): string {
  const t = renderHook(() => useTranslations('library'), {
    wrapper: ({ children }: { children: ReactNode }) => <IntlProvider locale="ko" messages={ko} timeZone="UTC">{children}</IntlProvider>,
  }).result.current;
  const show = vi.fn();
  report({ t, toast: { show } as never });
  return String(show.mock.lastCall?.[0]);
}

describe('the toast of an Add files that failed', () => {
  it.each([
    ['import-destination-not-a-folder', reasons.destination],
    ['permission-denied', reasons.permission],
    ['disk-full', reasons.diskFull],
  ])('gives the reason %s in the words the drop line uses', (code, words) => {
    const said = shown((toasts) => reportAddSourcesFailure(code, toasts));
    expect(said).toContain(words);
    expect(said).not.toContain(code);
  });

  it('never prints a reason it has no words for', () => {
    const said = shown((toasts) => reportAddSourcesFailure(new Error('No such file or directory (os error 2)'), toasts));
    expect(said).toContain(reasons.other);
    expect(said).not.toContain('os error');
  });
});
