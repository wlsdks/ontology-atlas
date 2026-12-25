/** macOS's own time for a double click. A system set to a shorter one counts two quick presses as one click each. */
const SECOND_PRESS_MS = 500;
/** How far a hand moves between two presses of the same place. */
const SAME_PLACE_PX = 4;

interface Press { x: number; y: number; at: number }
let latest: Press | null = null;
let before: Press | null = null;

if (typeof document !== 'undefined') {
  document.addEventListener('click', (event) => {
    // The keyboard and a script press without a place.
    if (event.detail === 0) return;
    before = latest;
    latest = { x: event.clientX, y: event.clientY, at: event.timeStamp };
  }, true);
}

/**
 * Whether the click being answered is the second of two quick ones in one place, also where the system counted them as
 * one click each. For a surface that comes up under the pointer at the first.
 */
export const isSecondPressHere = ({ detail }: { detail: number }): boolean =>
  detail > 1 ||
  (detail === 1 && before !== null && latest !== null && latest.at - before.at < SECOND_PRESS_MS && Math.hypot(latest.x - before.x, latest.y - before.y) <= SAME_PLACE_PX);
