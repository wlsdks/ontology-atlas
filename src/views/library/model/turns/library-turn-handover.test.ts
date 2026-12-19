import { describe, expect, it } from 'vitest';

import { beginLibraryTurn, endLibraryTurn, libraryPageOf, libraryTurnInFlight, seatLibraryPage } from './library-turn-handover';

const turn = (generation: number) => ({ kind: 'refresh', generation, readOnly: false, check: false, outliving: false, reportEpoch: 0 });

describe('a Library turn handed to the page that came back', () => {
  it('ends on the mounted page, and on its own page once none is mounted', () => {
    const own = { name: 'started it' };
    const back = { current: { name: 'came back' } };
    const release = seatLibraryPage('folder-a', back);
    expect(libraryPageOf('folder-a', own)).toBe(back.current);
    release();
    expect(libraryPageOf('folder-a', own)).toBe(own);
  });

  it('keeps a later turn in flight when an earlier one ends', () => {
    beginLibraryTurn('folder-b', turn(1));
    beginLibraryTurn('folder-b', turn(2));
    endLibraryTurn('folder-b', 1);
    expect(libraryTurnInFlight('folder-b')?.generation).toBe(2);
    endLibraryTurn('folder-b', 2);
    expect(libraryTurnInFlight('folder-b')).toBeNull();
  });
});
