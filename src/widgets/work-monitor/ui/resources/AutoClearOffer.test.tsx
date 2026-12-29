import { act, fireEvent, render, screen } from '@testing-library/react';
import { toast } from 'sonner';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { BuildOutputRead } from '@/shared/contract/work-status';
import { autoClearOffer } from '@/shared/lib/preferences/auto-clear-offer-preference';
import type { DiskReads } from '@/shared/lib/work-status/tauri-build-output';
import { computerPanel } from '@/shared/lib/work-status/computer-panel';
import { ToastProvider } from '@/shared/ui';
import ko from '../../../../../messages/ko.json';

import { AutoClearOffer } from './AutoClearOffer';

const read = vi.hoisted(() => vi.fn());
vi.mock('@/shared/lib/work-status/tauri-build-output', () => ({ readBuildOutput: read }));
vi.mock('../../model/use-work-repository', () => ({ useWorkRepository: () => ({ root: '/shop' }) }));

const GB = 1_000_000_000;
let freeGb = 500;
let pileGb = 0;
let keepsFree: 'gb200' | null = null;
let hasFigure = false;
let isLooking = true;
beforeEach(() => {
  vi.useFakeTimers();
  [freeGb, pileGb, keepsFree, hasFigure, isLooking] = [500, 0, null, false, true];
  autoClearOffer.reset();
  computerPanel.close();
  vi.spyOn(document, 'hasFocus').mockImplementation(() => isLooking);
  read.mockImplementation((_: string, reads: DiskReads) => {
    const readsFigure = reads !== 'space';
    hasFigure ||= readsFigure;
    const figure = hasFigure ? { incrementalBytes: 0, wholeProfileBytes: pileGb * GB, hasOutput: pileGb > 0, readAt: '' } : null;
    const value = { kind: 'offered', diskBytes: 1000 * GB, freeBytes: freeGb * GB, isLow: false, figure, isMeasuring: readsFigure, clearing: null, lastClear: null, rule: { keepsFree, choices: [], checkedAt: null, isRunningOut: false, hasFailed: false } };
    return Promise.resolve({ kind: 'ok', value: value as unknown as BuildOutputRead });
  });
});
afterEach(async () => {
  // Every provider shows what sonner's one store holds, so a message left standing would open the next test.
  toast.dismiss();
  await act(() => vi.advanceTimersByTimeAsync(1000));
  vi.useRealTimers();
  window.localStorage.clear();
});

const minutes = (count: number) => act(() => vi.advanceTimersByTimeAsync(count * 60_000));
const mount = () => render(<IntlProvider locale="ko" messages={ko}><ToastProvider><AutoClearOffer /></ToastProvider></IntlProvider>);
const said = () => screen.queryAllByText(/빌드 캐시가 \d+ GB 쌓였어요/).map(message => message.textContent);
const measured = () => read.mock.calls.filter(([, reads]) => reads !== 'space').length;

it('says that build cache piled up, and leads to where it is set', async () => {
  pileGb = 62;
  mount();
  await act(() => vi.advanceTimersByTimeAsync(3000));
  expect(said()).toEqual(['빌드 캐시가 60 GB 쌓였어요']);
  fireEvent.click(screen.getByRole('button', { name: '자동 비우기 설정' }));
  expect(computerPanel.isOpen()).toBe(true);
  computerPanel.close();
  const asked = read.mock.calls.length;
  await minutes(120);
  expect(read.mock.calls.length, 'nothing is looked at after that').toBe(asked);
  expect(autoClearOffer.read(), 'it was answered').toBe(false);
});

it('comes back with the next start when it went by itself, and not once it was closed', async () => {
  pileGb = 62;
  const first = mount();
  await minutes(60);
  expect(said(), 'said once while Atlas runs').toEqual([]);
  expect(autoClearOffer.read()).toBe(true);
  first.unmount();
  mount();
  await act(() => vi.advanceTimersByTimeAsync(3000));
  expect(said()).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Close notification' }));
  expect(autoClearOffer.read()).toBe(false);
});

it('waits for the person to look before it says so', async () => {
  pileGb = 30;
  isLooking = false;
  mount();
  await minutes(2);
  expect(said()).toEqual([]);
  isLooking = true;
  await act(() => vi.advanceTimersByTimeAsync(11_000));
  expect(said()).toHaveLength(1);
});

it('leaves a small pile alone, and reads the builds again only once space is gone', async () => {
  pileGb = 8;
  mount();
  await minutes(100);
  expect(said()).toEqual([]);
  expect(measured()).toBe(1);
  freeGb = 150;
  // Up to the next look, as the message goes by itself.
  await act(() => vi.advanceTimersByTimeAsync(20 * 60_000 + 6000));
  expect(measured()).toBe(2);
  expect(said(), 'on a disk that fills, 8 GB is worth a word').toEqual(['빌드 캐시가 8 GB 쌓였어요']);
});

it('tells nobody who has the rule on', async () => {
  pileGb = 62;
  keepsFree = 'gb200';
  mount();
  await minutes(5);
  expect(said()).toEqual([]);
  expect(measured()).toBe(0);
  expect(autoClearOffer.read()).toBe(false);
});
