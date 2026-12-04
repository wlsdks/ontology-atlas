import type { ChartSeat } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { roomsInReadingOrder, type ChartRoom } from './chart-rooms';

/** Above this many seats every room that holds seats is drawn folded, one open at a time. */
export const FOLD_ABOVE_SEATS = 40;

export const isFolded = (seatCount: number) => seatCount > FOLD_ABOVE_SEATS;

/** The rooms a folded chart folds: those at whose desks seats sit, in reading order. */
export function foldableRooms(rooms: readonly ChartRoom[]): ChartRoom[] {
  return roomsInReadingOrder(rooms).filter((room) => room.seats.length > 0);
}

/**
 * The room open on arrival: the first, in reading order, with a holding whose accounts differ or a
 * promise past due; with none, the first that holds seats.
 */
export function firstOpenRoom(rooms: readonly ChartRoom[]): string | null {
  const foldable = foldableRooms(rooms);
  const wanted = foldable.find((room) => room.unit.differ > 0 || room.unit.pastDue > 0) ?? foldable[0];
  return wanted?.unit.slug ?? null;
}

/** One small cell per seat of a folded room; every state differs in shape as well as colour. */
export type SeatCellState = 'ended' | 'differs' | 'noHolder' | 'decides' | 'plain';

export function seatCellState(seat: Pick<ChartSeat, 'ended' | 'differ' | 'holder' | 'holds'>): SeatCellState {
  if (seat.ended !== null) return 'ended';
  if (seat.differ > 0) return 'differs';
  if (seat.holder === null) return 'noHolder';
  if (seat.holds.some((holding) => holding.hold === 'decides')) return 'decides';
  return 'plain';
}
