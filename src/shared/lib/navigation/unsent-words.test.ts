// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';

import { keepPictures } from '@/shared/lib/agent-chat/chat-pictures';
import { clearKeptWords, holdsKeptWords } from './kept-words';
import { keepUnsentWords, unsentWords } from './unsent-words';

vi.mock('@/shared/lib/atlas-client/act', () => ({ offerAndPress: async () => ({ kind: 'ok', value: [{ kind: 'done', did: { number: 1, file: '/tmp/picture-1.png' } }] }) }));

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

it('keeps the words around a pasted picture, whose number the next run gives to another, and has quitting ask', async () => {
  URL.createObjectURL = () => 'blob:picture';
  const file = new File(['x'], 'button.png', { type: 'image/png' });
  const mark = await keepPictures({ items: [{ kind: 'file', type: file.type, getAsFile: () => file }] } as unknown as DataTransfer);
  keepUnsentWords('new-task', `Make it look like ${mark} [Image 7]`);
  expect(unsentWords('new-task')).toBe('Make it look like [Image 7]');
  expect(holdsKeptWords()).toBe(true);
  keepUnsentWords('new-task', 'Make it blue');
  expect(holdsKeptWords()).toBe(false);
});
