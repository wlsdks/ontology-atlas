/** Letters kept before a found word, so it does not start the row by itself. */
const KEPT_BEFORE = 12;

/**
 * Where a text cut at its front starts, on a whole word, so that the word at `foundAt` is in sight. The row
 * holds about `room` letters: no more is cut than it takes, and the word never stands at the very start.
 */
export function cutFrontAt(text: string, foundAt: number, room: number): number {
  const from = Math.min(foundAt - KEPT_BEFORE, text.length - room);
  if (from <= 0) return 0;
  const space = text.indexOf(" ", from);
  return space === -1 || space >= foundAt ? foundAt : space + 1;
}
