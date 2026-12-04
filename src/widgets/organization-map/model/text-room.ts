/**
 * Which words get drawn: titles under nodes and relation names on lit links share one pass. In
 * priority order each takes its box unless a box already taken overlaps it; node outlines are
 * taken before any word, so no word is drawn over a node, a title or another word. A forced box
 * (the selected or hovered title) is drawn wherever it falls and still takes its room.
 * O(n·k) for k words drawn, fine for the hundreds of documents a folder holds.
 */

export interface RoomBox {
  id: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface RoomCandidate extends RoomBox {
  force?: boolean;
}

/** Titles longer than this many characters end in an ellipsis. */
export const TITLE_MAX_CHARS = 22;

export function shortTitle(title: string): string {
  const characters = Array.from(title);
  return characters.length > TITLE_MAX_CHARS ? `${characters.slice(0, TITLE_MAX_CHARS - 1).join('').trimEnd()}…` : title;
}

function overlaps(a: RoomBox, b: RoomBox): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

/**
 * The ids of the candidates drawn, in priority order. `occupied` (node outlines) blocks every
 * candidate except a forced one.
 */
export function chooseTextRoom(
  candidates: readonly RoomCandidate[],
  viewport: { width: number; height: number },
  occupied: readonly RoomBox[] = [],
): Set<string> {
  const taken: RoomBox[] = [];
  const chosen = new Set<string>();
  for (const box of candidates) {
    if (box.right < 0 || box.left > viewport.width || box.bottom < 0 || box.top > viewport.height) continue;
    if (!box.force && (taken.some((other) => overlaps(box, other)) || occupied.some((other) => overlaps(box, other)))) continue;
    taken.push(box);
    chosen.add(box.id);
  }
  return chosen;
}
