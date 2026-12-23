import { DOUBLE_TAP_SLOP_PX, DOUBLE_TAP_WINDOW_MS } from "@/widgets/ontology-map";
import { holdFor, type CancelDelay } from "@/shared/lib/scheduling/delays";

/**
 * The first press of a double click on the map opens a panel, which can stand under the pointer
 * before the second press comes. Until the double-click window closes, or the pointer goes
 * elsewhere, such a panel lets a press through to the map beneath it.
 */

/** What the panels' box wears: the panels inside ask for the pointer themselves, so each is told not to. */
export const SECOND_PRESS_CLASS = "data-[second-press]:**:pointer-events-none!";

const boxes = new Set<HTMLElement>();
let stopExpecting: (() => void) | null = null;

const mark = (box: HTMLElement) => box.toggleAttribute("data-second-press", stopExpecting !== null);

/** Call on every press the map itself receives; a press for the menu starts no double click. */
export function expectSecondPress({ clientX, clientY, button, ctrlKey }: Pick<PointerEvent, "clientX" | "clientY" | "button" | "ctrlKey">): void {
  stopExpecting?.();
  if (button !== 0 || ctrlKey) return;
  let ending: CancelDelay | null = null;
  const release = () => {
    ending?.();
    ending = holdFor(stop, DOUBLE_TAP_WINDOW_MS);
  };
  const move = (event: PointerEvent) => {
    if (Math.hypot(event.clientX - clientX, event.clientY - clientY) > DOUBLE_TAP_SLOP_PX) stop();
  };
  const stop = () => {
    ending?.();
    window.removeEventListener("pointerup", release, true);
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("pointercancel", stop, true);
    stopExpecting = null;
    boxes.forEach(mark);
  };
  window.addEventListener("pointerup", release, true);
  window.addEventListener("pointermove", move, true);
  window.addEventListener("pointercancel", stop, true);
  stopExpecting = stop;
  boxes.forEach(mark);
}

/** Ref for the box that holds the panels a press on the map can open; it also wears `SECOND_PRESS_CLASS`. */
export function letsSecondPressThrough(box: HTMLElement | null): (() => void) | undefined {
  if (!box) return undefined;
  boxes.add(box);
  mark(box);
  return () => void boxes.delete(box);
}
