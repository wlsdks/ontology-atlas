import type { PictureLayout } from './layout';

interface Stop {
  number: string;
  column: number;
  y: number;
}

/** What an arrow key, Home or End leads to from the ticket with the focus; `null` where there is nothing, `undefined` for another key. O(n). */
export function walkTo({ tickets, untaken }: PictureLayout, from: string, key: string): string | null | undefined {
  const stops: Stop[] = [...untaken, ...tickets.map(({ ticket, column, y }) => ({ number: ticket.number, column, y }))];
  const here = stops.find(({ number }) => number === from);
  if (!here) return null;
  const nearest = (among: Stop[]) => among.reduce<Stop | null>((best, stop) => (best === null || Math.abs(stop.y - here.y) < Math.abs(best.y - here.y) ? stop : best), null)?.number ?? null;
  const inColumn = stops.filter(({ column }) => column === here.column);
  switch (key) {
    case 'ArrowUp': return nearest(inColumn.filter(({ y }) => y < here.y));
    case 'ArrowDown': return nearest(inColumn.filter(({ y }) => y > here.y));
    case 'ArrowLeft': return nearest(nextColumn(stops, here.column, -1));
    case 'ArrowRight': return nearest(nextColumn(stops, here.column, 1));
    case 'Home': return stops[0]!.number;
    case 'End': return stops.at(-1)!.number;
    default: return undefined;
  }
}

function nextColumn(stops: readonly Stop[], from: number, step: -1 | 1): Stop[] {
  const beside = stops.filter(({ column }) => (column - from) * step > 0);
  const next = step > 0 ? Math.min(...beside.map(({ column }) => column)) : Math.max(...beside.map(({ column }) => column));
  return beside.filter(({ column }) => column === next);
}
