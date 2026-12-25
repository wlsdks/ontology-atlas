import type { MouseEvent } from 'react';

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

const followsAPressHere = () =>
  before !== null && latest !== null && latest.at - before.at < SECOND_PRESS_MS && Math.hypot(latest.x - before.x, latest.y - before.y) <= SAME_PLACE_PX;

/**
 * Answers only the first press of a click. What stands above or beside a control may go at the first
 * press of a double click and bring the control under the pointer: the second press is not for it.
 */
export const firstPress = <Pressed extends Element>(press: (event: MouseEvent<Pressed>) => void) => (event: MouseEvent<Pressed>) => {
  if (event.detail === 0 || (event.detail === 1 && !followsAPressHere())) press(event);
};
