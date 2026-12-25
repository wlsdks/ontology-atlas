import { writeFileSync } from 'node:fs';
import { threadId } from 'node:worker_threads';

import { expect, it, vi } from 'vitest';

import { answer, store } from './store';

vi.mock('./store', async (original) => ({ ...(await original<typeof import('./store')>()), answer: () => 'mocked' }));

/** Every way a file can disturb the next one, with nothing put back on purpose. */
it('leaves something behind in every place a file can reach', () => {
  window.addEventListener('page-leak', () => { (globalThis as Record<string, unknown>).leakedPress = true; });
  document.body.append(Object.assign(document.createElement('p'), { id: 'left-behind' }));
  document.documentElement.setAttribute('data-left', 'behind');
  localStorage.setItem('left', 'behind');
  sessionStorage.setItem('left', 'behind');
  (globalThis as Record<string, unknown>).leakedGlobal = true;
  vi.stubGlobal('fetch', () => 'stubbed');
  window.matchMedia = (() => 'replaced') as unknown as typeof window.matchMedia;
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, value: 4242 });
  Array.prototype.at = () => 'replaced' as never;
  store.opened += 1;
  expect(answer()).toBe('mocked');
  performance.mark('left-behind');
  vi.stubEnv('ATLAS_PAGE_LEAK', 'stubbed');
  process.env.ATLAS_PAGE_LEAK_WRITTEN = 'written';
  process.on('uncaughtException', () => {});
  process.on('atlas-page-leak', () => {});
  Object.assign(process, { pageLeft: window });
  vi.useFakeTimers({ now: 0 });
  writeFileSync(process.env.ATLAS_PAGE_LEAK_OUT!, String(threadId));
});
