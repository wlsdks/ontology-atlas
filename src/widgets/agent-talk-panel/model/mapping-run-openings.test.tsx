import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';

import { useRequestOpenings } from './mapping-run-history';

const words = vi.hoisted(() => ({ fails: true }));
vi.mock('@/messages/ko/agentTalk.json', async (importOriginal) => {
  const { default: ko } = await importOriginal<{ default: { suggest: object } }>();
  return {
    get default() {
      if (words.fails) throw new Error('the file did not arrive');
      return ko;
    },
  };
});
vi.mock('@/shared/lib/failures/report-webview-error', () => ({ reportWebviewError: vi.fn() }));

afterEach(() => vi.restoreAllMocks());

it('asks again for the words that did not arrive, the next time they are needed', async () => {
  const first = renderHook(() => useRequestOpenings(true));
  await waitFor(() => expect(reportWebviewError).toHaveBeenCalledTimes(1));
  expect(first.result.current).toEqual([]);
  first.unmount();
  words.fails = false;
  const next = renderHook(() => useRequestOpenings(true));
  await waitFor(() => expect(next.result.current.length).toBeGreaterThan(3));
});
