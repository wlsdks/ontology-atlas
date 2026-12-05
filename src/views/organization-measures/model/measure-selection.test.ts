import { describe, expect, it } from 'vitest';

import type { MeasureReading } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { readingIdentity, readingIndexOf } from './measure-selection';

const reading = (value: number, when: string, quote = 'q'): MeasureReading => ({
  value, when, basis: 'seen', by: null, byTitle: null, sample: null, source: 'sources/a.md', quote, baseline: false,
});

describe('the open reading across re-reads', () => {
  it('follows the reading it names when a re-read adds an earlier one, and lets go once it is gone', () => {
    const open = reading(11.2, '2026-12-19');
    const before = [reading(14, '2026-11-10'), open];
    expect(readingIndexOf(before, readingIdentity(open))).toBe(1);

    const earlierAdded = [reading(16, '2026-10-01'), reading(14, '2026-11-10'), open];
    expect(readingIndexOf(earlierAdded, readingIdentity(open))).toBe(2);

    const quoteChanged = [reading(14, '2026-11-10'), reading(11.2, '2026-12-19', 'another quote')];
    expect(readingIndexOf(quoteChanged, readingIdentity(open))).toBeNull();
    expect(readingIndexOf([reading(14, '2026-11-10')], readingIdentity(open))).toBeNull();
  });
});
