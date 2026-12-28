/**
 * Whose values the map reads. The map page's are the root element's; a map that stands inside
 * another page has its own, set as custom properties on the element it stands in. One map is
 * mounted at a time, so the readers ask here instead of being handed an element each.
 */
let stand: Element | null = null;
/** Raised as the stand changes: a reader's cache made under another number is another map's. */
let turn = 0;

export const tokenStand = (): Element => stand ?? document.documentElement;
export const tokenTurn = (): number => turn;

/** Reads every value from `element` until the returned call, which the map makes as it leaves. */
export function standTokensIn(element: Element): () => void {
  stand = element;
  turn += 1;
  return () => {
    if (stand !== element) return;
    stand = null;
    turn += 1;
  };
}
