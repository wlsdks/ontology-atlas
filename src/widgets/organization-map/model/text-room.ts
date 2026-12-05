/**
 * Which words get drawn: titles under nodes and relation names on lit links share one pass. In
 * priority order each takes its box unless a box already taken overlaps it; node outlines are
 * taken before any word, so no word is drawn over a node, a title or another word. A forced box
 * (the selected or hovered title) is drawn wherever it falls and still takes its room.
 * Boxes sit in a grid of `CELL_PX` cells, so a candidate tests only the boxes in the cells it
 * covers: O(o + k) for o reserved outlines and k candidates while a box spans a bounded number of
 * cells, instead of testing every taken box and every outline per candidate.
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
  /** Candidates sharing a group are one word's places, best first: the first that fits takes it. */
  group?: string;
}

/** Titles longer than this many characters end in an ellipsis. */
export const TITLE_MAX_CHARS = 22;

export function shortTitle(title: string): string {
  const characters = Array.from(title);
  return characters.length > TITLE_MAX_CHARS ? `${characters.slice(0, TITLE_MAX_CHARS - 1).join('').trimEnd()}…` : title;
}

/** About a title's height and half a short title's width: most boxes cover one to four cells. */
const CELL_PX = 64;
/** Cell coordinates fold into one number; a screen is far smaller than this many cells across. */
const CELL_SPAN = 1 << 16;

function overlaps(a: RoomBox, b: RoomBox): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

class BoxGrid {
  private readonly cells = new Map<number, RoomBox[]>();

  private forEachCell(box: RoomBox, visit: (key: number) => boolean | void): boolean {
    const left = Math.floor(box.left / CELL_PX);
    const right = Math.floor(box.right / CELL_PX);
    const top = Math.floor(box.top / CELL_PX);
    const bottom = Math.floor(box.bottom / CELL_PX);
    for (let x = left; x <= right; x += 1) {
      for (let y = top; y <= bottom; y += 1) if (visit((x + CELL_SPAN / 2) * CELL_SPAN + (y + CELL_SPAN / 2)) === true) return true;
    }
    return false;
  }

  add(box: RoomBox): void {
    this.forEachCell(box, (key) => {
      const cell = this.cells.get(key);
      if (cell) cell.push(box);
      else this.cells.set(key, [box]);
    });
  }

  hits(box: RoomBox): boolean {
    return this.forEachCell(box, (key) => this.cells.get(key)?.some((other) => overlaps(box, other)) ?? false);
  }
}

/**
 * The ids of the candidates drawn, in priority order. `occupied` (node outlines and marks) blocks
 * every candidate except a forced one; of a group, at most its first candidate that fits is drawn.
 */
export function chooseTextRoom(
  candidates: readonly RoomCandidate[],
  viewport: { width: number; height: number },
  occupied: readonly RoomBox[] = [],
): Set<string> {
  const grid = new BoxGrid();
  for (const box of occupied) grid.add(box);
  const chosen = new Set<string>();
  const placed = new Set<string>();
  for (const box of candidates) {
    if (box.group !== undefined && placed.has(box.group)) continue;
    if (box.right < 0 || box.left > viewport.width || box.bottom < 0 || box.top > viewport.height) continue;
    if (!box.force && grid.hits(box)) continue;
    grid.add(box);
    chosen.add(box.id);
    if (box.group !== undefined) placed.add(box.group);
  }
  return chosen;
}
