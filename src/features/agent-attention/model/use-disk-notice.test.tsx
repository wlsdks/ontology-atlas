import { act, render } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { invokeOf } from '../../../../tests/helpers/fake-operations';
import ko from '../../../../messages/ko.json';

import { useDiskNotice } from './use-disk-notice';

const tauri = vi.hoisted(() => ({ invoke: vi.fn(), isTauri: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => tauri);

let freeBytes: number | null = null;
let isAnswering = true;
beforeEach(() => {
  vi.useFakeTimers();
  tauri.isTauri.mockReturnValue(true);
  tauri.invoke.mockImplementation(invokeOf({ build_output_runs_out: () => {
    if (!isAnswering) throw new Error('no answer');
    return { freeBytes };
  }, attention_notify: () => null }));
});
afterEach(() => {
  vi.useRealTimers();
  tauri.invoke.mockReset();
  tauri.isTauri.mockReset();
  window.localStorage.clear();
});

const notices = () => tauri.invoke.mock.calls.filter(([command]) => command === 'attention_notify').map(([, notice]) => notice as unknown);
const minutes = (count: number) => act(() => vi.advanceTimersByTimeAsync(count * 60_000));
function Watcher() {
  useDiskNotice();
  return null;
}
const mount = () => render(<IntlProvider locale="ko" messages={ko}><Watcher /></IntlProvider>);

it('says once that the disk runs out, and again only after there was room', async () => {
  freeBytes = null;
  mount();
  await minutes(3);
  expect(notices()).toEqual([]);
  freeBytes = 61_900_000_000;
  await minutes(5);
  expect(notices()).toEqual([{ title: '디스크 61 GB 남음', body: 'Atlas가 더 비울 수 있는 것이 없어요. 곧 빌드가 멈출 수 있어요.' }]);
  isAnswering = false;
  await minutes(2);
  isAnswering = true;
  await minutes(2);
  expect(notices(), 'no answer is no room').toHaveLength(1);
  freeBytes = null;
  await minutes(2);
  freeBytes = 40_000_000_000;
  await minutes(2);
  expect(notices()).toHaveLength(2);
});

it('sends none while the person keeps notices off', async () => {
  window.localStorage.setItem('atlas.feature.agentAttention.systemNotification', 'off');
  freeBytes = 1_000_000_000;
  mount();
  await minutes(3);
  expect(notices()).toEqual([]);
});
