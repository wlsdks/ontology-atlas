import type { ChartSeat, ChartUnit, OrganizationChart } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** A room as drawn: its unit, the rooms drawn inside it and the seats at its desks, in folder order. */
export interface ChartRoom {
  unit: ChartUnit;
  rooms: ChartRoom[];
  seats: ChartSeat[];
  /** Seats in this room and every room inside it. */
  seatCount: number;
}

/** The floor: the top-level rooms, and the "Not placed" zone beside the tray. */
export interface ChartFloor {
  rooms: ChartRoom[];
  notPlaced: { units: ChartUnit[]; seats: ChartSeat[] };
}

/**
 * The rooms the command's answer draws. A unit is drawn inside its `partOf`; one without, or whose
 * `partOf` names no unit, is a top-level room. A link that would close a loop is not followed: the
 * first unit of the loop in folder order is drawn at the top level. A top-level unit that holds no
 * seat and has no room inside it, and a seat with no unit that is on file, go to "Not placed".
 */
export function chartFloor(chart: Pick<OrganizationChart, 'units' | 'seats'>): ChartFloor {
  const bySlug = new Map(chart.units.map((unit) => [unit.slug, unit]));
  const parentOf = new Map<string, string | null>();
  for (const unit of chart.units) {
    parentOf.set(unit.slug, unit.partOf !== null && bySlug.has(unit.partOf) && unit.partOf !== unit.slug ? unit.partOf : null);
  }
  // Each loop is broken once, at its first unit in folder order.
  for (const unit of chart.units) {
    const seen = new Set<string>([unit.slug]);
    let at = parentOf.get(unit.slug) ?? null;
    while (at !== null && !seen.has(at)) {
      seen.add(at);
      at = parentOf.get(at) ?? null;
    }
    if (at !== null) {
      const loop: string[] = [];
      let step: string | null = at;
      do {
        loop.push(step!);
        step = parentOf.get(step!) ?? null;
      } while (step !== null && step !== at);
      const first = chart.units.find((candidate) => loop.includes(candidate.slug));
      if (first) parentOf.set(first.slug, null);
    }
  }

  const rooms = new Map<string, ChartRoom>();
  for (const unit of chart.units) rooms.set(unit.slug, { unit, rooms: [], seats: [], seatCount: 0 });
  const notPlacedSeats: ChartSeat[] = [];
  for (const seat of chart.seats) {
    const room = seat.unit !== null ? rooms.get(seat.unit) : undefined;
    if (room) room.seats.push(seat);
    else notPlacedSeats.push(seat);
  }
  const top: ChartRoom[] = [];
  for (const unit of chart.units) {
    const parent = parentOf.get(unit.slug) ?? null;
    if (parent === null) top.push(rooms.get(unit.slug)!);
    else rooms.get(parent)!.rooms.push(rooms.get(unit.slug)!);
  }
  const count = (room: ChartRoom): number => {
    room.seatCount = room.seats.length + room.rooms.reduce((sum, inner) => sum + count(inner), 0);
    return room.seatCount;
  };
  for (const room of top) count(room);

  const placed = top.filter((room) => room.seats.length > 0 || room.rooms.length > 0);
  return {
    rooms: placed,
    notPlaced: {
      units: top.filter((room) => !placed.includes(room)).map((room) => room.unit),
      seats: notPlacedSeats,
    },
  };
}

/** Every room of the floor, each before the rooms inside it, in reading order. */
export function roomsInReadingOrder(rooms: readonly ChartRoom[]): ChartRoom[] {
  const order: ChartRoom[] = [];
  const walk = (room: ChartRoom) => {
    order.push(room);
    room.rooms.forEach(walk);
  };
  rooms.forEach(walk);
  return order;
}
