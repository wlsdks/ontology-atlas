import type { ReactNode } from 'react';
import { act, cleanup, renderHook, screen } from '@testing-library/react';
import { toast } from 'sonner';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { copyText } from '@/shared/lib/clipboard/copy-text';
import { jobCopy } from '@/shared/lib/organization/taught-jobs';
import { ToastProvider } from '@/shared/ui';

import messages from '../../../../messages/ko.json';
import { useCopyRules } from './use-copy-rules';

vi.mock('@/shared/lib/clipboard/copy-text', () => ({ copyText: vi.fn() }));
vi.mock('@/shared/lib/organization/taught-jobs', () => ({ jobCopy: vi.fn() }));

const words = messages.teachAi.copy;
const wrapper = ({ children }: { children: ReactNode }) => <IntlProvider locale="ko" messages={messages}><ToastProvider>{children}</ToastProvider></IntlProvider>;
const copy = () => {
  const { result } = renderHook(() => useCopyRules('/v'), { wrapper });
  return act(() => result.current('q.md'));
};

beforeEach(() => {
  vi.mocked(copyText).mockReset().mockResolvedValue(true);
  vi.mocked(jobCopy).mockReset().mockResolvedValue({ kind: 'ok', value: { text: '# Quotes', leftOut: 0 } });
});
// The notices outlive the page, so one test's would stand in the next.
const leave = () => {
  act(() => void toast.dismiss());
  cleanup();
};
afterEach(leave);

it('puts the sentence that forbids guessing and its day before the rules, and says that a copy does not follow', async () => {
  await copy();
  const [text] = vi.mocked(copyText).mock.lastCall!;
  expect(text).toMatch(/짐작하지 말고 .+\(\d{4}-\d{2}-\d{2}에 복사\)\n\n# Quotes$/);
  expect(await screen.findByText(words.done)).toBeTruthy();
  expect(screen.getByText(words.after)).toBeTruthy();
});

it('counts the parts the copy lacks', async () => {
  vi.mocked(jobCopy).mockResolvedValue({ kind: 'ok', value: { text: '# Quotes', leftOut: 2 } });
  await copy();
  expect(await screen.findByText(words.doneWithout.replace('{count}', '2'))).toBeTruthy();
});

it('never says copied when the clipboard refused or the file could not be read', async () => {
  vi.mocked(copyText).mockResolvedValue(false);
  await copy();
  expect(await screen.findByText(words.failed.replace(' {reason}', ''))).toBeTruthy();
  leave();
  vi.mocked(jobCopy).mockResolvedValue({ kind: 'failed', failure: { code: 'job-unreadable', class: 'conflict', retry: { kind: 'never' } } as never });
  await copy();
  expect(await screen.findByText(/^복사하지 못했어요\./)).toBeTruthy();
  expect(copyText).toHaveBeenCalledTimes(1);
});
