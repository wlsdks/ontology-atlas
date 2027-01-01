import type { PictureLayout } from './layout';
import { PANEL_ROOM_PX, RIGHT_ROOM_PX, RULER_PX, STRIP_PX } from './measures';

/** How far the picture slides left, so that the pressed ticket stands clear of the panel and as many lit ones as fit. */
export function slideForPanel({ tickets, untaken }: PictureLayout, frame: { widthPx: number; scrolledPx: number; hasStrip: boolean }, pressed: string | null, lit: ReadonlySet<string>): number {
  const clearPx = frame.scrolledPx + frame.widthPx - PANEL_ROOM_PX - (frame.hasStrip ? STRIP_PX : 0) - RIGHT_ROOM_PX;
  const boxes = [...untaken.map(({ number, x, width }) => ({ number, x, end: x + width })), ...tickets.map(({ ticket, x, width }) => ({ number: ticket.number, x, end: x + width }))];
  const shown = boxes.filter(({ number }) => number === pressed || lit.has(number));
  if (shown.length === 0) return 0;
  const needed = (boxes.find(({ number }) => number === pressed)?.end ?? 0) - clearPx;
  const farthest = Math.max(...shown.map(({ end }) => end)) - clearPx;
  const mostWithoutLoss = Math.min(...shown.map(({ x }) => x)) - RULER_PX - frame.scrolledPx;
  return Math.max(0, needed, Math.min(farthest, mostWithoutLoss));
}
