/**
 * Which titles get drawn: in priority order, each takes its box unless a box already taken overlaps
 * it, so zooming out thins them most-connected first and no title is drawn over another.
 * O(n·k) for k titles drawn, fine for the hundreds of documents a folder holds.
 */

export interface TitleBox {
  slug: string;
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

export function chooseTitles(candidates: readonly TitleBox[], viewport: { width: number; height: number }): Set<string> {
  const taken: TitleBox[] = [];
  const chosen = new Set<string>();
  for (const box of candidates) {
    if (box.right < 0 || box.left > viewport.width || box.bottom < 0 || box.top > viewport.height) continue;
    if (taken.some((other) => box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top)) continue;
    taken.push(box);
    chosen.add(box.slug);
  }
  return chosen;
}
