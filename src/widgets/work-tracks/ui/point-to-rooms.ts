import { MOTION } from '@/shared/motion';
import type { RoomAlert } from '../model/room-look';
import { afterDelay, type CancelDelay } from '@/shared/lib/scheduling/sleep';

/** How long the rooms a header warning counts stay outlined after it is clicked. */
const FLASH_MS = MOTION.choreography.duration * 3000;

const flashEnds = new WeakMap<HTMLElement, CancelDelay>();

/** Scrolls the first room into view and outlines each for a moment; clicking again restarts the outline rather than stacking it. */
function outline(rooms: readonly HTMLElement[], reduced: boolean): void {
  const first = rooms[0];
  if (!first) return;
  first.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
  for (const room of rooms) {
    room.dataset.flash = 'false';
    void room.offsetWidth;
    room.dataset.flash = 'true';
    flashEnds.get(room)?.();
    flashEnds.set(room, afterDelay(() => {
      delete room.dataset.flash;
      flashEnds.delete(room);
    }, FLASH_MS));
  }
}

/** Shows which rooms, or by session which session blocks, a header warning counts; only those drawn now. */
export function pointToRooms(alert: RoomAlert, reduced: boolean): void {
  const counted = document.querySelectorAll<HTMLElement>(
    `[data-testid="work-room"][data-room-alert="${alert}"], [data-testid="work-session-block"][data-room-alert="${alert}"]`,
  );
  outline([...counted].filter(element => element.getClientRects().length > 0), reduced);
}

/** Shows the rooms the header's memory or CPU words name, heaviest first. */
export function pointToRoomKeys(keys: readonly string[], reduced: boolean): void {
  const rooms = keys.flatMap(key => {
    const room = document.querySelector<HTMLElement>(`[data-testid="work-room"][data-room-key="${CSS.escape(key)}"]`);
    return room ? [room] : [];
  });
  outline(rooms, reduced);
}
