/**
 * Which words get drawn: titles beside nodes and relation names on lit links share one room. In
 * priority order each word tries its places and takes the first that fits: some of it on screen,
 * and at least the room's gap from every box already taken, node outlines (taken before any word)
 * included, except its own node's outline. A forced box (the selected or hovered title) is taken
 * wherever it falls. A place is tested from four numbers, so a place that does not fit allocates
 * nothing. Boxes sit in a grid of `CELL_PX` cells, so a test reads only the boxes in the cells it
 * covers: O(o + k) for o outlines and k tested places while a box spans a bounded number of cells.
 */

export interface RoomBox {
  id: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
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

const cellKey = (x: number, y: number) => (x + CELL_SPAN / 2) * CELL_SPAN + (y + CELL_SPAN / 2);

export class TextRoom {
  private readonly cells = new Map<number, RoomBox[]>();
  private readonly viewport: { width: number; height: number };
  private readonly gapPx: number;

  constructor(viewport: { width: number; height: number }, occupied: readonly RoomBox[] = [], gapPx = 0) {
    this.viewport = viewport;
    this.gapPx = gapPx;
    for (const box of occupied) this.take(box);
  }

  /**
   * Whether the box `left, top, right, bottom` may be taken: some of it on screen, and no taken box
   * nearer than the gap but the one whose id is `owner` (a title's own node).
   */
  fits(left: number, top: number, right: number, bottom: number, owner?: string): boolean {
    if (right < 0 || left > this.viewport.width || bottom < 0 || top > this.viewport.height) return false;
    const l = left - this.gapPx;
    const t = top - this.gapPx;
    const r = right + this.gapPx;
    const b = bottom + this.gapPx;
    for (let x = Math.floor(l / CELL_PX); x <= Math.floor(r / CELL_PX); x += 1) {
      for (let y = Math.floor(t / CELL_PX); y <= Math.floor(b / CELL_PX); y += 1) {
        const cell = this.cells.get(cellKey(x, y));
        if (!cell) continue;
        for (const other of cell) {
          if (other.id !== owner && l < other.right && r > other.left && t < other.bottom && b > other.top) return false;
        }
      }
    }
    return true;
  }

  take(box: RoomBox): void {
    for (let x = Math.floor(box.left / CELL_PX); x <= Math.floor(box.right / CELL_PX); x += 1) {
      for (let y = Math.floor(box.top / CELL_PX); y <= Math.floor(box.bottom / CELL_PX); y += 1) {
        const key = cellKey(x, y);
        const cell = this.cells.get(key);
        if (cell) cell.push(box);
        else this.cells.set(key, [box]);
      }
    }
  }
}
