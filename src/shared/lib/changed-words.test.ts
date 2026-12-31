import { describe, expect, it } from 'vitest';

import { changedWords } from './changed-words';

const side = (runs: ReturnType<typeof changedWords>, left: 'removed' | 'added') => runs!.filter(({ is }) => is !== left).map(({ text }) => text).join('');

describe('changedWords', () => {
  it('holds both texts whole and marks only what differs', () => {
    const [before, now] = ['Every write waits for a yes.', 'Every write but a preview waits for a yes.'];
    const runs = changedWords(before, now);
    expect(side(runs, 'added')).toBe(before);
    expect(side(runs, 'removed')).toBe(now);
    expect(runs!.some(({ is }) => is === 'removed')).toBe(false);
  });

  it('keeps a Korean word whole', () => {
    expect(changedWords('모든 쓰기가 허락을 기다려요', '모든 쓰기는 허락을 기다려요')).toContainEqual({ text: '쓰기가', is: 'removed' });
  });

  it('reads neighbouring changes as one, the old words before the new', () => {
    const [before, now] = ['It goes out by email within a minute.', 'It goes out by email in the nightly run.'];
    const runs = changedWords(before, now);
    expect(runs).toEqual([{ text: 'It goes out by email ', is: 'same' }, { text: 'within a minute', is: 'removed' }, { text: 'in the nightly run', is: 'added' }, { text: '.', is: 'same' }]);
    expect(changedWords('a b c d e', 'a c d e f')!.filter(({ is }) => is !== 'added').map(({ text }) => text).join('')).toBe('a b c d e');
  });

  it('says nothing of two texts that share little', () => {
    expect(changedWords('One lock for each session', 'Tokens stay in the keychain')).toBeNull();
  });
});
