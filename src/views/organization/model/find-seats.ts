import type { MeetingSeat } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** The words of a find, folded the way a seat's words are folded before they are compared. */
function wordsOf(text: string): string[] {
  return text.normalize('NFKC').toLocaleLowerCase().split(/\s+/).filter(Boolean);
}

function searchableText(seat: MeetingSeat): string {
  return [seat.title, seat.holder ?? '', seat.unit?.title ?? ''].join('\n').normalize('NFKC').toLocaleLowerCase();
}

/**
 * The seats the list shows for a find. With nothing typed, every seat in the brief's order. With a
 * find, the ticked seats first, found or not, so the room never leaves the list, then every other
 * seat whose title, holder or unit holds each word typed, both in the brief's order.
 */
export function findSeats(seats: readonly MeetingSeat[], room: readonly string[], find: string): readonly MeetingSeat[] {
  const words = wordsOf(find);
  if (words.length === 0) return seats;
  const ticked: MeetingSeat[] = [];
  const found: MeetingSeat[] = [];
  for (const seat of seats) {
    if (room.includes(seat.slug)) ticked.push(seat);
    else {
      const text = searchableText(seat);
      if (words.every((word) => text.includes(word))) found.push(seat);
    }
  }
  return [...ticked, ...found];
}
