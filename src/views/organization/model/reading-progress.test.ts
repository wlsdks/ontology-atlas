import { describe, expect, it } from 'vitest';

import { readingStep, readsFewerThanWait } from './reading-progress';

describe('the line a read shows while it runs', () => {
  it('says it is reading until every source it was sent has been read', () => {
    expect(readingStep({ sent: 7, read: 0, written: 0 })).toBe('reading');
    expect(readingStep({ sent: 7, read: 6, written: 0 })).toBe('reading');
  });

  it('says all is read once the last sent source is read and nothing is written yet', () => {
    expect(readingStep({ sent: 7, read: 7, written: 0 })).toBe('allRead');
  });

  it('counts the documents as soon as the first one is written, read or not', () => {
    expect(readingStep({ sent: 7, read: 7, written: 1 })).toBe('written');
    expect(readingStep({ sent: 7, read: 3, written: 2 })).toBe('written');
  });

  it('never calls a request that sent nothing all read', () => {
    expect(readingStep({ sent: 0, read: 0, written: 0 })).toBe('reading');
  });
});

describe('the scope line under the read button', () => {
  it('shows only when fewer are sent than wait', () => {
    expect(readsFewerThanWait(8, 12)).toBe(true);
    expect(readsFewerThanWait(7, 7)).toBe(false);
    expect(readsFewerThanWait(0, 0)).toBe(false);
  });
});
