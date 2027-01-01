// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';

import { clearKeptWords, holdsKeptWords } from './kept-words';
import { keepUnsentWords, unsentWords } from './unsent-words';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  clearKeptWords();
});

it('keeps words until they are sent or cleared, and leaves nothing behind', () => {
  keepUnsentWords('new-task', 'Fix the cart');
  expect(unsentWords('new-task')).toBe('Fix the cart');
  expect(holdsKeptWords(), 'quitting loses nothing, so it asks nothing').toBe(false);
  keepUnsentWords('new-task', ' ');
  expect(unsentWords('new-task')).toBe('');
  expect(localStorage).toHaveLength(0);
});

it('has quitting ask about words that could not be kept', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
  keepUnsentWords('new-task', 'Fix the cart');
  expect(holdsKeptWords()).toBe(true);
  keepUnsentWords('new-task', '');
  expect(holdsKeptWords()).toBe(false);
});
