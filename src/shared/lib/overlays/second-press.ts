/** macOS's own time for a double click. A system set to a shorter one counts two quick presses as one click each. */
const SECOND_PRESS_MS = 500;
/** How far a hand moves between two presses of the same place. */
const SAME_PLACE_PX = 4;

interface Press { x: number; y: number; at: number; path: readonly EventTarget[] }
let latest: Press | null = null;
let before: Press | null = null;

const isSecondOf = (first: Press | null, { clientX, clientY, timeStamp }: MouseEvent): boolean =>
  first !== null && timeStamp - first.at < SECOND_PRESS_MS && Math.hypot(clientX - first.x, clientY - first.y) <= SAME_PLACE_PX;

/** The press that made its own surface leave: a second one there was meant for what is gone. */
let answered: Press | null = null;
/** The press now held down began as such a second one, so it ends as one too. */
let isDropped = false;

const grounds = new Set<Element>();
/** A panel over the ground can shrink at the first press, and the second then lands on the ground it stood over. */
const fellThrough = (event: MouseEvent): boolean => {
  if (event.type !== 'pointerdown' || !isSecondOf(latest, event)) return false;
  const path = event.composedPath();
  return [...grounds].some((ground) => path.includes(ground) && !latest!.path.includes(ground));
};

const dropSecond = (event: MouseEvent) => {
  if (event.type === 'click' && event.detail === 0) return;
  if (event.type === 'pointerdown') isDropped = false;
  isDropped ||= isSecondOf(answered, event) || fellThrough(event);
  if (!isDropped) return;
  event.preventDefault();
  event.stopImmediatePropagation();
};

/** A key or a way back between the two may have brought the surface again, so the next press is a new one. */
const forgetAnswered = () => {
  answered = null;
};

if (typeof window !== 'undefined') {
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick'] as const) window.addEventListener(type, dropSecond, true);
  for (const type of ['keydown', 'popstate'] as const) window.addEventListener(type, forgetAnswered, true);
}

/**
 * Keeps the second of two quick presses from what lies behind `surface`, which goes at the first. Called as it goes;
 * it does nothing where the last press was made elsewhere.
 */
export function stopSecondPress(surface: Element | null): void {
  if (surface !== null && latest?.path.includes(surface)) answered = latest;
}

/** `stopSecondPress` as a `ref`, for a surface that goes without an exit. */
export const stopsSecondPress = (surface: Element | null) => () => stopSecondPress(surface);

/** Call with a ground panels stand over, as the map: it takes no second press begun on one of them. Returns the undo. */
export function takesNoFallenPress(ground: Element): () => void {
  grounds.add(ground);
  return () => void grounds.delete(ground);
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', (event) => {
    // The keyboard and a script press without a place.
    if (event.detail === 0) return;
    before = latest;
    latest = { x: event.clientX, y: event.clientY, at: event.timeStamp, path: event.composedPath() };
  }, true);
}

/**
 * Whether the click being answered is the second of two quick ones in one place, also where the system counted them as
 * one click each. For a surface that comes up under the pointer at the first.
 */
export const isSecondPressHere = ({ detail }: { detail: number }): boolean =>
  detail > 1 ||
  (detail === 1 && before !== null && latest !== null && latest.at - before.at < SECOND_PRESS_MS && Math.hypot(latest.x - before.x, latest.y - before.y) <= SAME_PLACE_PX);
