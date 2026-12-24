import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider, useTranslations } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import ko from '../../../../messages/ko.json';
import { reportAddedSources, reportAddSourcesFailure } from './report-added-sources';

const reasons = ko.library.drop.failureReasons;

/** The toast of a Korean screen: its line, and the detail under it. */
function shown(report: (toasts: Parameters<typeof reportAddSourcesFailure>[1]) => void): string {
  const t = renderHook(() => useTranslations('library'), {
    wrapper: ({ children }: { children: ReactNode }) => <IntlProvider locale="ko" messages={ko} timeZone="UTC">{children}</IntlProvider>,
  }).result.current;
  const show = vi.fn();
  report({ t, toast: { show, dismiss: vi.fn() } as never });
  return [show.mock.lastCall?.[0], show.mock.lastCall?.[3]?.description].filter(Boolean).join('\n');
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

it('names each file an Add files could not copy, with its reason, and counts those past the fifth', () => {
  const failed = (pickedName: string, reason: string) => ({ pickedName, relativePath: null, sha256: null, size: null, status: 'failed' as const, reason });
  const results = [failed('회의록.pdf', 'permission-denied'), failed('b.docx', 'disk-full'), ...['c', 'd', 'e', 'f', 'g'].map((name) => failed(name, 'source-missing'))];
  const said = shown((toasts) => reportAddedSources({ results, importId: null, cancelled: false }, toasts));
  expect(said).toContain(`회의록.pdf: ${reasons.permission}`);
  expect(said).toContain(`b.docx: ${reasons.diskFull}`);
  expect(said).toContain(`e: ${reasons.sourceMissing}`);
  expect(said).not.toContain(' f:');
  expect(said).toContain('+2');
});

it("takes the last failure's notice down once a later Add files copies everything", () => {
  const show = vi.fn();
  const dismiss = vi.fn();
  const toasts = { t: Object.assign((key: string) => key, {}), toast: { show, dismiss } } as never;
  const row = (status: 'added' | 'failed') => ({ pickedName: 'a.md', relativePath: null, sha256: null, size: null, status, reason: 'disk-full' });
  reportAddedSources({ results: [row('failed')], importId: null, cancelled: false } as never, toasts);
  expect(dismiss).not.toHaveBeenCalled();
  reportAddedSources({ results: [row('added')], importId: null, cancelled: false } as never, toasts, { isAddedShown: true });
  expect(dismiss).toHaveBeenCalledWith(show.mock.calls[0]![3].offer);
});

it('names a file that was not added and the one that already holds its content', () => {
  const same = (pickedName: string, relativePath: string) => ({ pickedName, relativePath, sha256: 'h', size: 1, status: 'duplicate' as const, reason: null });
  const say = (...results: ReturnType<typeof same>[]) => shown((toasts) => reportAddedSources({ results, importId: null, cancelled: false }, toasts));
  expect(say(same('새 공지.md', 'sources/영업 시간.md'))).toBe('“새 공지.md” 파일은 “영업 시간.md” 파일과 내용이 같아서 넣지 않았어요');
  const two = say(same('새 공지.md', 'sources/영업 시간.md'), same('a.pdf', 'sources/a.pdf'));
  expect(two).toContain('2개');
  expect(two).toContain('새 공지.md = 영업 시간.md · a.pdf');
});
