import { describe, expect, it } from 'vitest';

import { openingTab } from './use-opening-tab';

describe('the tab Review opens on where no one chose', () => {
  it('is To review only where the read list asks something', () => {
    expect(openingTab({ hasRows: true, isListRead: true })).toBe('recheck');
    expect(openingTab({ hasRows: false, isListRead: true })).toBe('merged');
  });

  it('waits for the list to be read, since a row on the way may be one a mark already settled', () => {
    expect(openingTab({ hasRows: true, isListRead: false })).toBeNull();
    expect(openingTab({ hasRows: false, isListRead: false })).toBeNull();
  });
});
