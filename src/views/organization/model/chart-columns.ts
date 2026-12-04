import type { ChartRoom } from './chart-rooms';

/** A room's weight on the floor: its header, its seats, and the same for every room inside it. */
export function roomWeight(room: ChartRoom): number {
  return 1 + room.seats.length + room.rooms.reduce((sum, inner) => sum + roomWeight(inner), 0);
}

/**
 * The top-level rooms dealt into `count` columns: each room, in reading order, goes to the
 * column that weighs least so far (the leftmost on a tie), so every column keeps reading order and
 * the columns end as even as that greedy rule gives. The weight ignores which room is open, so
 * opening a folded room never moves a room to another column.
 */
export function balancedColumns(rooms: readonly ChartRoom[], count: number): ChartRoom[][] {
  const columns = Array.from({ length: Math.max(1, count) }, () => ({ rooms: [] as ChartRoom[], weight: 0 }));
  for (const room of rooms) {
    const lightest = columns.reduce((best, column) => (column.weight < best.weight ? column : best));
    lightest.rooms.push(room);
    lightest.weight += roomWeight(room);
  }
  return columns.map((column) => column.rooms).filter((column, index) => index === 0 || column.length > 0);
}
