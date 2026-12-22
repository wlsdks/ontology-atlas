interface Place {
  x: number;
  y: number;
}

/** The room a mark and its title take, in world units: a title stands beside a mark or under a unit's. */
const ROOM = { x: 200, y: 88 } as const;

/**
 * The place nearest `from` where a new document covers none of `taken`, nor any title of theirs.
 * It looks in widening half-room rings; `taken` documents can fill at most a bounded number of them.
 */
export function clearPlace(from: Place, taken: readonly Place[]): Place {
  const clear = (at: Place) => taken.every((place) => Math.abs(place.x - at.x) >= ROOM.x || Math.abs(place.y - at.y) >= ROOM.y);
  if (clear(from)) return from;
  const last = 4 * Math.ceil(Math.sqrt(taken.length)) + 4;
  for (let ring = 1; ring <= last; ring += 1) {
    const places: Place[] = [];
    for (let column = -ring; column <= ring; column += 1) {
      const step = Math.abs(column) === ring ? 1 : 2 * ring;
      for (let row = -ring; row <= ring; row += step) places.push({ x: (column * ROOM.x) / 2, y: (row * ROOM.y) / 2 });
    }
    // Nearest first, and under before over: a list of new names reads downwards.
    places.sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y) || b.y - a.y);
    for (const offset of places) {
      const at = { x: from.x + offset.x, y: from.y + offset.y };
      if (clear(at)) return at;
    }
  }
  return from;
}
