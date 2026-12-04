import { describe, expect, it } from 'vitest';

import type { ChartSeat, ChartUnit } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { chartFloor, roomsInReadingOrder } from './chart-rooms';

const unit = (slug: string, partOf: string | null = null): ChartUnit => ({
  slug, title: slug, partOf, partOfDiffers: false, ended: null, holds: [], seats: 0, differ: 0, pastDue: 0,
});
const seat = (slug: string, unitSlug: string | null): ChartSeat => ({
  slug, title: slug, unit: unitSlug, holder: null, ended: null, holds: [], ask: 0, differ: 0, pastDue: null, promises: [],
});
const titles = (rooms: ReturnType<typeof chartFloor>['rooms']) => roomsInReadingOrder(rooms).map((room) => room.unit.slug);

describe('chartFloor', () => {
  it('draws a unit inside its partOf and a seat in the room of its unit, counting seats down the rooms', () => {
    const floor = chartFloor({
      units: [unit('team', 'division'), unit('division')],
      seats: [seat('lead', 'team'), seat('head', 'division')],
    });
    expect(floor.rooms.map((room) => room.unit.slug)).toEqual(['division']);
    const [division] = floor.rooms;
    expect(division.seats.map((each) => each.slug)).toEqual(['head']);
    expect(division.rooms.map((room) => room.unit.slug)).toEqual(['team']);
    expect(division.rooms[0].seats.map((each) => each.slug)).toEqual(['lead']);
    expect(division.seatCount).toBe(2);
    expect(floor.notPlaced).toEqual({ units: [], seats: [] });
  });

  it('puts a seat with no unit, or a unit that names none on file, in Not placed', () => {
    const floor = chartFloor({ units: [unit('team')], seats: [seat('lead', 'team'), seat('nobody', null), seat('stray', 'gone')] });
    expect(floor.notPlaced.seats.map((each) => each.slug)).toEqual(['nobody', 'stray']);
  });

  it('draws a unit whose partOf names no unit at the top level, and an empty top-level unit in Not placed', () => {
    const floor = chartFloor({
      units: [unit('orphan', 'missing'), unit('empty'), unit('outer'), unit('inner', 'outer')],
      seats: [seat('lead', 'orphan')],
    });
    expect(floor.rooms.map((room) => room.unit.slug)).toEqual(['orphan', 'outer']);
    // `outer` holds no seat itself but has a room inside it, so it is placed.
    expect(floor.notPlaced.units.map((each) => each.slug)).toEqual(['empty']);
  });

  it('breaks a loop of part_of at its first unit in folder order and draws every unit once', () => {
    const floor = chartFloor({
      units: [unit('a', 'c'), unit('b', 'a'), unit('c', 'b'), unit('self', 'self')],
      seats: [seat('lead', 'c'), seat('own', 'self')],
    });
    expect(titles(floor.rooms)).toEqual(['a', 'b', 'c', 'self']);
    expect(floor.rooms.map((room) => room.unit.slug)).toEqual(['a', 'self']);
    expect(floor.rooms[0].seatCount).toBe(1);
  });
});
