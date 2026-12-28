import type { Frame } from './frame';

/** A box on the stage, in pixels. */
export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

export interface NameBox extends Box {
  /** The place it names. */
  readonly place: number;
}

const MARK_RADIUS = { project: 18, domain: 18, concept: 9, piece: 2.6 } as const;

export const meet = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** The box each mark of the map takes in a frame. */
export function markBoxes({ shop, at }: Frame): readonly NameBox[] {
  return shop.places.flatMap(({ index, kind }) => {
    const point = at[index];
    if (!point) return [];
    const radius = MARK_RADIUS[kind] * point.k;
    return [{ place: index, left: point.x - radius, right: point.x + radius, top: point.y - radius, bottom: point.y + radius }];
  });
}

/**
 * The places whose names have no room: a name gives way to the stage's sides, to every mark but
 * its own and to the names before it. Languages differ in length, so the room the app found for one is not there for all.
 */
export function crowdedOut(names: readonly NameBox[], marks: readonly NameBox[], width: number): ReadonlySet<number> {
  const standing: NameBox[] = [];
  const out = new Set<number>();
  for (const name of names) {
    const cut = name.left < 0 || name.right > width;
    if (cut || marks.some((mark) => mark.place !== name.place && meet(mark, name)) || standing.some((other) => meet(other, name))) out.add(name.place);
    else standing.push(name);
  }
  return out;
}
