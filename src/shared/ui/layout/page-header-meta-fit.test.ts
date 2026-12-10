import { describe, expect, it } from 'vitest';
import { metaFitsInline } from './page-header-meta-fit';

/** A 1040 px window's bar: a 200 px folder and title, a 180 px action, 40 px gutters. */
const base = { titleEnd: 240, metaLead: 12, rowGap: 20, others: [180], paddingRight: 40, rowWidth: 976 };

describe('metaFitsInline', () => {
  it('keeps a short meta on the row', () => {
    expect(metaFitsInline({ ...base, metaWidth: 300 })).toBe(true);
  });

  it('moves a long meta off the row once the sum passes the row by a pixel', () => {
    // 240 + 12 + 484 + 20 + 180 + 40 = 976: fits exactly; one more pixel does not.
    expect(metaFitsInline({ ...base, metaWidth: 484 })).toBe(true);
    expect(metaFitsInline({ ...base, metaWidth: 485 })).toBe(false);
  });

  it('counts every other child with its gap', () => {
    expect(metaFitsInline({ ...base, metaWidth: 300, others: [180, 200] })).toBe(false);
  });
});
