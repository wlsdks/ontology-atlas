import { beforeEach, expect, it, vi } from 'vitest';

import { DESTINATION_ADDRESS } from '@/shared/config/destinations';

import { seatAsker } from './use-workarounds-fix-loop';

const dock = vi.hoisted(() => ({ shown: null as string | null, running: 'atlas/fix-one' }));
vi.mock('./fix-runs', () => ({
  createFixRunsStore: () => ({
    subscribe: () => () => undefined,
    read: () => ({ runs: [], shown: dock.shown === null ? null : { fixId: dock.shown, stage: 'fixing' } }),
    show: (fixId: string) => { if (fixId === dock.running) dock.shown = fixId; },
    hide: () => { dock.shown = null; },
  }),
}));

beforeEach(() => { dock.shown = 'atlas/fix-one'; });

it('takes the shown fix out of the map\u2019s dock for a request of the open folder\u2019s own conversation', () => {
  expect(seatAsker(DESTINATION_ADDRESS.map, null)).toBe(true);
  expect(dock.shown).toBeNull();
});

it('seats the fix that asks, and says when that fix is gone', () => {
  dock.shown = null;
  expect(seatAsker(DESTINATION_ADDRESS.map, 'atlas/fix-gone')).toBe(false);
  expect(seatAsker(DESTINATION_ADDRESS.map, 'atlas/fix-one')).toBe(true);
  expect(dock.shown).toBe('atlas/fix-one');
});

it('leaves the map\u2019s dock alone for a request another screen shows', () => {
  expect(seatAsker(DESTINATION_ADDRESS.library, null)).toBe(true);
  expect(dock.shown).toBe('atlas/fix-one');
});
