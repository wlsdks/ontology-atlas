import { describe, expect, it } from 'vitest';

import type { ChartSeat, ChartUnit } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { firstOpenRoom, FOLD_ABOVE_SEATS, isFolded, seatCellState } from './chart-folding';
import { chartFloor } from './chart-rooms';

const unit = (slug: string, partOf: string | null, counts: Partial<Pick<ChartUnit, 'differ' | 'pastDue'>> = {}): ChartUnit => ({
  slug, title: slug, partOf, partOfDiffers: false, ended: null, holds: [], seats: 0, differ: 0, pastDue: 0, ...counts,
});
const seat = (slug: string, unitSlug: string | null, fields: Partial<ChartSeat> = {}): ChartSeat => ({
  slug, title: slug, unit: unitSlug, holder: 'Someone', ended: null, holds: [], ask: 0, differ: 0, pastDue: null, promises: [], ...fields,
});

describe('folding', () => {
  it('folds from the forty-first seat', () => {
    expect(FOLD_ABOVE_SEATS).toBe(40);
    expect(isFolded(40)).toBe(false);
    expect(isFolded(41)).toBe(true);
  });

  it('opens first the first room in reading order with a differ or past-due count, else the first with seats', () => {
    const units = [unit('division', null), unit('quiet', 'division'), unit('late', 'division', { pastDue: 1 }), unit('tense', null, { differ: 2 })];
    const seats = [seat('a', 'quiet'), seat('b', 'late'), seat('c', 'tense')];
    expect(firstOpenRoom(chartFloor({ units, seats }).rooms)).toBe('late');
    const calm = units.map((each) => ({ ...each, differ: 0, pastDue: 0 }));
    expect(firstOpenRoom(chartFloor({ units: calm, seats }).rooms)).toBe('quiet');
  });

  it('draws each seat as a cell whose state differs in shape as well as colour', () => {
    expect(seatCellState(seat('ended', null, { ended: '2026-01-01', differ: 1 }))).toBe('ended');
    expect(seatCellState(seat('differs', null, { differ: 1, holder: null }))).toBe('differs');
    expect(seatCellState(seat('vacant', null, { holder: null }))).toBe('noHolder');
    expect(seatCellState(seat('decides', null, { holds: [{ slug: 'd', title: 'd', short: 'd', type: 'decision', hold: 'decides', differs: false, others: [], paperOnly: [] }] }))).toBe('decides');
    expect(seatCellState(seat('plain', null))).toBe('plain');
  });
});
