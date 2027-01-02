/** A list's heading with the line under it, and one of its rows, at the ordinary text size. */
export const HEADING_PX = 41;
export const ROW_PX = 48;
/** With less room than two rows the lists keep their headings alone. */
const LEAST_ROWS_PX = 2 * ROW_PX;
export const PLACE_GAP_PX = 8;

/** How what is pressed and the lists share the place: the description takes what it needs, the lists the rest. */
export function splitPlace(height: number, cardNeeds: number | null, headings: number, scale: number): { card: number; lists: number; areListsCollapsed: boolean } {
  if (cardNeeds === null) return { card: 0, lists: height, areListsCollapsed: false };
  const least = headings * HEADING_PX * scale + 2;
  const room = height - PLACE_GAP_PX - cardNeeds - least;
  if (room >= LEAST_ROWS_PX * scale) return { card: cardNeeds, lists: height - PLACE_GAP_PX - cardNeeds, areListsCollapsed: false };
  return { card: Math.max(0, Math.min(cardNeeds, height - PLACE_GAP_PX - least)), lists: least, areListsCollapsed: true };
}
