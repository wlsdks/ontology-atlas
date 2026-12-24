import { readFileSync } from 'node:fs';
import { threadId } from 'node:worker_threads';

import { expect, it, vi } from 'vitest';

import { answer, store } from './store';

it('runs in the worker the first file ran in', () => {
  expect(String(threadId)).toBe(readFileSync(process.env.ATLAS_PAGE_LEAK_OUT!, 'utf8'));
});

it('finds no listener on the window', () => {
  window.dispatchEvent(new Event('page-leak'));
  expect((globalThis as Record<string, unknown>).leakedPress).toBeUndefined();
});

it('finds an empty document', () => {
  expect(document.getElementById('left-behind')).toBeNull();
  expect(document.documentElement.hasAttribute('data-left')).toBe(false);
});

it('finds empty storage', () => {
  expect([localStorage.length, sessionStorage.length]).toEqual([0, 0]);
});

it('finds the globals and the built-ins as they were', () => {
  expect((globalThis as Record<string, unknown>).leakedGlobal).toBeUndefined();
  expect(String(fetch)).not.toContain('stubbed');
  expect(window.matchMedia('(min-width: 1px)')).not.toBe('replaced');
  expect(document.createElement('div').offsetWidth).toBe(0);
  expect([1, 2].at(-1)).toBe(2);
});

it('loads its own modules, not the mocked or used ones', () => {
  expect(answer()).toBe('real');
  expect(store.opened).toBe(0);
});

it('finds the real clock and no marks', () => {
  expect(vi.isFakeTimers()).toBe(false);
  expect(Date.now()).toBeGreaterThan(Date.UTC(2026, 0));
  expect(performance.getEntriesByName('left-behind')).toEqual([]);
});

it('finds the environment and the listeners of the process as they were', () => {
  expect([process.env.ATLAS_PAGE_LEAK, process.env.ATLAS_PAGE_LEAK_WRITTEN]).toEqual([undefined, undefined]);
  expect([process.listenerCount('uncaughtException'), process.listenerCount('atlas-page-leak')]).toEqual([1, 0]);
});

it('sees that the first page is closed and its own is not', () => {
  const { pageLeft } = process as unknown as { pageLeft: Window };
  expect([pageLeft.closed, Boolean(window.closed)]).toEqual([true, false]);
});
