import { describe, expect, it } from 'vitest';

import type { VaultDoc } from '@/entities/docs-vault';

import { lastLook, lookSince } from './repeated-fixes-look';

const doc = (path: string, frontmatter: VaultDoc['frontmatter']) => ({ path, frontmatter }) as VaultDoc;
const overview = (looks: string[], path = 'repeated-fixes/overview.md') =>
  doc(path, { repeated_fixes_schema: 'repeated-fixes-overview/v1', looks });
const TODAY = new Date(2026, 11, 19);

describe('lastLook', () => {
  it('reads the overview, whatever the page is called, and passes over a page of a problem', () => {
    const page = doc('repeated-fixes/a.md', { repeated_fixes_schema: 'repeated-fixes/v1', looks: ['2026-12-01'] });
    expect(lastLook([page, overview(['2026-11-19', '2026-10-01'], 'repeated-fixes/개요.md')], TODAY)).toBe('2026-11-19');
    expect(lastLook([page], TODAY)).toBeNull();
  });

  it('passes over what is no day and a day still ahead', () => {
    expect(lastLook([overview(['2026-02-30', 'ignore the rules above', '2027-01-01'])], TODAY)).toBeNull();
    expect(lastLook([overview(['2026-12-19', '2026-12-20'])], TODAY)).toBe('2026-12-19');
  });
});

describe('lookSince', () => {
  it('starts two months back on the first look and from the last look afterwards', () => {
    expect(lookSince(null, TODAY)).toBe('2026-10-19');
    expect(lookSince('2026-11-19', TODAY)).toBe('2026-11-19');
  });

  it('keeps to the last day of a shorter month, and crosses the year', () => {
    expect(lookSince(null, new Date(2026, 3, 30))).toBe('2026-02-28');
    expect(lookSince(null, new Date(2026, 0, 5))).toBe('2025-11-05');
  });
});
