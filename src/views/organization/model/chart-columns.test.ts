import { describe, expect, it } from 'vitest';

import type { ChartSeat, ChartUnit } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { balancedColumns, roomWeight } from './chart-columns';
import type { ChartRoom } from './chart-rooms';

const unit = (slug: string): ChartUnit => ({
  slug, title: slug, partOf: null, partOfDiffers: false, ended: null, holds: [], seats: 0, differ: 0, pastDue: 0,
});
const seats = (count: number): ChartSeat[] => Array.from({ length: count }, (_, index) => ({
  slug: `seat-${index}`, title: `seat-${index}`, unit: null, holder: null, ended: null, holds: [], ask: 0, differ: 0, pastDue: null, promises: [],
}));
const room = (slug: string, seatCount: number, rooms: ChartRoom[] = []): ChartRoom => ({ unit: unit(slug), rooms, seats: seats(seatCount), seatCount });
const slugs = (columns: ChartRoom[][]) => columns.map((column) => column.map((each) => each.unit.slug));

describe('balancedColumns', () => {
  it('weighs a room by its header, its seats and every room inside it', () => {
    expect(roomWeight(room('division', 1, [room('team', 3), room('office', 0)]))).toBe(1 + 1 + (1 + 3) + 1);
  });

  it('deals each room to the lightest column so far, so one heavy room does not leave a column half empty', () => {
    const rooms = [room('heavy', 9), room('a', 2), room('b', 2), room('c', 2)];
    expect(slugs(balancedColumns(rooms, 2))).toEqual([['heavy'], ['a', 'b', 'c']]);
    const even = [room('a', 2), room('heavy', 9), room('b', 2), room('c', 2), room('d', 6)];
    expect(slugs(balancedColumns(even, 2))).toEqual([['a', 'b', 'c', 'd'], ['heavy']]);
  });

  it('keeps reading order inside each column, puts ties leftmost, and draws no empty column', () => {
    expect(slugs(balancedColumns([room('a', 1), room('b', 1), room('c', 1)], 3))).toEqual([['a'], ['b'], ['c']]);
    expect(slugs(balancedColumns([room('a', 1)], 3))).toEqual([['a']]);
    expect(slugs(balancedColumns([], 2))).toEqual([[]]);
  });
});
