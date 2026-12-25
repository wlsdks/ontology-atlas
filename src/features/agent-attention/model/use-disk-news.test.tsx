import { act, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { invokeOf } from '../../../../tests/helpers/fake-operations';
import { ToastProvider } from '@/shared/ui';
import ko from '../../../../messages/ko.json';

import { useDiskNews } from './use-disk-news';

const tauri = vi.hoisted(() => ({ invoke: vi.fn(), isTauri: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => tauri);
const router = vi.hoisted(() => ({ navigate: vi.fn(), latestLocation: { search: {} as { view?: string } } }));
vi.mock('@tanstack/react-router', async (actual) => ({ ...(await actual<object>()), useNavigate: () => router.navigate, useRouter: () => router }));

let gainedBytes = 0;
let freeBytes: number | null = null;
let isAnswering = true;
let isOn = true;
let told: unknown[] = [];
let isLooking = true;
beforeEach(() => {
  vi.useFakeTimers();
  told = [];
  gainedBytes = 0;
  freeBytes = null;
  isOn = true;
  router.latestLocation.search = {};
  vi.spyOn(document, 'hasFocus').mockImplementation(() => isLooking);
  isLooking = true;
  tauri.isTauri.mockReturnValue(true);
  tauri.invoke.mockImplementation(invokeOf({ build_output_rule_news: () => {
    if (!isAnswering) throw new Error('no answer');
    return { isOn, shortFreeBytes: freeBytes, gainedBytes };
  }, attention_notify: (notice) => {
    told.push(notice);
    return null;
  } }));
});
afterEach(() => {
  vi.useRealTimers();
  tauri.invoke.mockReset();
  tauri.isTauri.mockReset();
  window.localStorage.clear();
});

const notices = () => told;
const minutes = (count: number) => act(() => vi.advanceTimersByTimeAsync(count * 60_000));
function Watcher() {
  useDiskNews();
  return null;
}
const mount = () => render(<IntlProvider locale="ko" messages={ko}><ToastProvider><Watcher /></ToastProvider></IntlProvider>);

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

it('has the system ask for its permission as the rule goes on, not when the disk runs out', async () => {
  mount();
  await minutes(1);
  expect(notices(), 'on before this page').toEqual([]);
  isOn = false;
  await minutes(1);
  isOn = true;
  await minutes(5);
  expect(notices()).toEqual([{ title: '빌드 캐시 자동 비우기를 켰어요', body: '더 비울 수 있는 것이 없으면 여기로 알려 드려요.' }]);
});

it('says in the app too that the disk runs out, once the person looks', async () => {
  const short = () => screen.queryAllByText(/더 비울 빌드 캐시가 없어요/).map(message => message.textContent);
  window.localStorage.setItem('atlas.feature.agentAttention.systemNotification', 'off');
  isLooking = false;
  freeBytes = 61_900_000_000;
  mount();
  await minutes(3);
  expect(short()).toEqual([]);
  isLooking = true;
  await act(() => vi.advanceTimersByTimeAsync(11_000));
  expect(short()).toEqual(['디스크 61 GB 남음: 더 비울 빌드 캐시가 없어요']);
  fireEvent.click(screen.getByRole('button', { name: '보기' }));
  expect(router.navigate).toHaveBeenCalledWith(expect.objectContaining({ search: { view: 'resources' } }));
  await minutes(5);
  expect(short(), 'once').toEqual([]);
});

const GB = 1_000_000_000;
const said = () => screen.queryAllByText(/자동으로 비워/).map(message => message.textContent);

it('says in the app that it cleared by itself, once the person looks, and leads to the disk', async () => {
  gainedBytes = 70 * GB;
  mount();
  await minutes(1);
  expect(said(), 'from before this page').toEqual([]);
  isLooking = false;
  gainedBytes += 4.8 * GB;
  await minutes(1);
  expect(said()).toEqual([]);
  isLooking = true;
  await act(() => vi.advanceTimersByTimeAsync(11_000));
  expect(said()).toEqual(['빌드 캐시를 자동으로 비워 4 GB 확보했어요']);
  fireEvent.click(screen.getByRole('button', { name: '보기' }));
  expect(router.navigate).toHaveBeenCalledWith(expect.objectContaining({ search: { view: 'resources' } }));
});

it('sums up what a busy day clears, and says nothing beside the line that says it', async () => {
  mount();
  await minutes(1);
  gainedBytes = 2 * GB;
  await minutes(1);
  gainedBytes = 5 * GB;
  await minutes(3);
  gainedBytes = 9 * GB;
  await minutes(4);
  expect(said().filter(message => !message?.includes('2 GB'))).toEqual([]);
  await minutes(3);
  router.latestLocation.search = { view: 'resources' };
  gainedBytes = 30 * GB;
  await minutes(12);
  router.latestLocation.search = {};
  await minutes(12);
  expect(said().some(message => message?.includes('30') || message?.includes('21'))).toBe(false);
});
