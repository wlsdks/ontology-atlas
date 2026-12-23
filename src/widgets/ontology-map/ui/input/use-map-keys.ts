import { useEffect, useEffectEvent, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";
import { keyboardZoomIntent } from "@/shared/lib/map-canvas/pointer/keyboard-zoom";

/** A field, a list and any composite whose rows, tabs or handle answer keys of their own. */
const KEEPS_ITS_KEYS = [
  "input", "textarea", "select", "[contenteditable]:not([contenteditable='false'])", "[aria-modal='true']",
  ...["listbox", "option", "menu", "menuitem", "menuitemradio", "menuitemcheckbox", "combobox", "slider", "spinbutton", "separator",
    "tab", "tree", "treeitem", "radio", "grid", "gridcell", "dialog", "alertdialog"].map((role) => `[role='${role}']`),
].join(",");
const ARROWS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

/** Whether an arrow would scroll something the focus stands in. O(depth). */
function standsInAScroller(target: Element): boolean {
  for (let el: Element | null = target; el !== null && el !== document.body; el = el.parentElement) {
    if (el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth) continue;
    const { overflowX, overflowY } = getComputedStyle(el);
    if (/auto|scroll/.test(`${overflowX} ${overflowY}`)) return true;
  }
  return false;
}

/** Whether a press the page's focus did not take is the map's: its zoom, its fit or its walk. */
export function mapTakesKey(event: KeyboardEvent, canvas: HTMLElement | null): boolean {
  if (event.defaultPrevented || event.isComposing || canvas === null) return false;
  if (event.metaKey || event.ctrlKey || event.altKey) return false;
  const arrow = ARROWS.has(event.key);
  if (arrow ? event.shiftKey : keyboardZoomIntent(event) === null) return false;
  const target = event.target instanceof Element ? event.target : null;
  if (target === canvas || target?.closest(KEEPS_ITS_KEYS)) return false;
  if (arrow && target !== null && standsInAScroller(target)) return false;
  if (canvas.closest("[inert], [hidden], [aria-hidden='true']") !== null) return false;
  return canvas.checkVisibility?.({ visibilityProperty: true }) ?? true;
}

/**
 * The map's 0, +, - and arrows wherever the focus rests on the map's screen, as its letter keys work.
 * The canvas's own handler answers while the canvas has the focus. `blocked` while a surface over the
 * map owns the keyboard.
 */
export function useMapKeys(canvasRef: RefObject<HTMLCanvasElement | null>, blocked: boolean, onKey: (event: ReactKeyboardEvent<HTMLCanvasElement>) => void): void {
  const answer = useEffectEvent((event: KeyboardEvent) => {
    if (blocked || !mapTakesKey(event, canvasRef.current)) return;
    // The handler reads only the key, its modifiers and its time, which both kinds of event carry.
    onKey(event as unknown as ReactKeyboardEvent<HTMLCanvasElement>);
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => answer(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
}
