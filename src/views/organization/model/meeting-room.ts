/**
 * The room is the seats the person ticked, in the order ticked, kept in the address as `room`: a
 * comma-separated list of seat slugs. The address holds `room` while the meeting view is open, an
 * empty one when no seat is ticked yet.
 */

/** The room an address names: its slugs in order, each once, blanks left out. */
export function roomOfAddress(text: string | undefined): string[] {
  if (!text) return [];
  const room: string[] = [];
  for (const part of text.split(',')) {
    const slug = part.trim();
    if (slug && !room.includes(slug)) room.push(slug);
  }
  return room;
}

export function addressOfRoom(room: readonly string[]): string {
  return room.join(',');
}

/** The room with `slug` ticked last, or unticked when it was in the room. */
export function toggleSeat(room: readonly string[], slug: string): string[] {
  return room.includes(slug) ? room.filter((seat) => seat !== slug) : [...room, slug];
}

export const sameRoom = (left: readonly string[], right: readonly string[]) =>
  left.length === right.length && left.every((slug, index) => slug === right[index]);
