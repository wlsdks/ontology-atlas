import { describe, expect, it } from 'vitest';

import { openingTab } from './use-opening-tab';

describe('the tab Review opens on where no one chose', () => {
  it('is To review only where the read list asks something', () => {
    expect(openingTab({ asksSomething: true, isListRead: true })).toBe('recheck');
    expect(openingTab({ asksSomething: false, isListRead: true })).toBe('merged');
  });

  it('waits for the list to be read, since a row on the way may be one a mark already settled', () => {
    expect(openingTab({ asksSomething: true, isListRead: false })).toBeNull();
    expect(openingTab({ asksSomething: false, isListRead: false })).toBeNull();
  });
});
