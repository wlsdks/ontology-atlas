import type { PictureLayout, PlacedLine, PlacedTicket } from './layout';

/** A stretch of the picture, in its own pixels. */
export interface Stretch {
  from: number;
  to: number;
}

const meets = (top: number, bottom: number, { from, to }: Stretch) => bottom >= from && top <= to;

/** What the window shows and as much above and below it; the ticket that has the focus is always there. O(n). */
export function inView({ tickets, lines }: PictureLayout, stretch: Stretch, focused: string | null): { tickets: PlacedTicket[]; lines: PlacedLine[] } {
  return {
    tickets: tickets.filter(({ ticket, y, height }) => ticket.number === focused || meets(y, y + height, stretch)),
    lines: lines.filter(({ top, bottom }) => meets(top, bottom, stretch)),
  };
}

/** The stretch for a window scrolled to `scrollTop`, in steps of half a window, so that few scrolls change it. */
export function stretchAt(scrollTop: number, windowPx: number): Stretch {
  const stepPx = Math.max(1, windowPx / 2);
  const from = Math.floor(scrollTop / stepPx) * stepPx;
  return { from: from - windowPx, to: from + 2.5 * windowPx };
}
