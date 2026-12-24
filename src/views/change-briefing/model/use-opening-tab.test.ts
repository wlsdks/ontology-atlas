import { describe, expect, it } from 'vitest';

import { openingTab } from './use-opening-tab';

const facts = { hasRows: false, isListRead: true, lastWork: 'none' } as const;

describe('the tab Review opens on where no one chose', () => {
  it('is To review for a row to look at or a last work, before the other is known', () => {
    expect(openingTab({ hasRows: true, isListRead: false, lastWork: 'reading' })).toBe('recheck');
    expect(openingTab({ hasRows: false, isListRead: false, lastWork: 'found' })).toBe('recheck');
  });

  it('is Merged only once it is known that there is neither', () => {
    expect(openingTab(facts)).toBe('merged');
    expect(openingTab({ ...facts, isListRead: false })).toBeNull();
    expect(openingTab({ ...facts, lastWork: 'reading' })).toBeNull();
  });
});
