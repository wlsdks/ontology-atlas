/**
 * Where the way card docks: along the top or the bottom of the free stage, whichever leaves the
 * lit way the more room once the card is there. `free` is the stage less what the list, the panel
 * and the key cover; `way` the box round the way's documents on screen now. The camera then keeps
 * the way in the ground the card leaves, so the card covers neither end nor any document between.
 */

export interface ScreenBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type WayCardSide = 'top' | 'bottom';

export function wayCardSide(free: ScreenBox, way: ScreenBox | null, cardHeight: number): WayCardSide {
  if (!way) return 'top';
  // The room above the way and below it, and how much of the way each side's card would cover.
  const above = way.top - free.top;
  const below = free.bottom - way.bottom;
  const coverTop = Math.max(0, cardHeight - above);
  const coverBottom = Math.max(0, cardHeight - below);
  if (coverTop !== coverBottom) return coverTop < coverBottom ? 'top' : 'bottom';
  return above >= below ? 'top' : 'bottom';
}
