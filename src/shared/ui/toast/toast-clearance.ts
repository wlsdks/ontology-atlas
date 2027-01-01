import { TOAST_FLOOR_MAX_SHARE } from './toast-walls';

/**
 * A toast never lies over a control or words that stay put. The walls (`toast-walls.ts`) give it a lane,
 * but a window too narrow for a lane, or a dialog, can still put a button under it. Once its box is
 * measured it keeps its place when that is clear, or moves aside, and only then up, to the nearest
 * place that is. On a page with no such place, first the words a scroll moves away do not count, a
 * heading aside, and then nothing that scrolls.
 */

export const TOAST_SHIFT_VAR = '--app-toast-shift';
export const TOAST_LIFT_VAR = '--app-toast-lift';

/** Air kept between a toast and the controls beside it, and the window's edges. */
export const TOAST_CONTROL_GAP_PX = 8;

export interface ToastBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface ToastMove {
  /** px to the right; negative is left. */
  shift: number;
  /** px up. */
  lift: number;
}

const HOME: ToastMove = { shift: 0, lift: 0 };

/** The free x nearest to `home` for a box `width` wide between `min` and `max`, or null. */
function nearestFreeLeft(home: number, width: number, min: number, max: number, taken: readonly ToastBox[]): number | null {
  const fits = (left: number) =>
    left >= min && left + width <= max &&
    taken.every((box) => left + width + TOAST_CONTROL_GAP_PX <= box.left || left - TOAST_CONTROL_GAP_PX >= box.right);
  let best: number | null = null;
  // Every nearest place touches its home, an edge of the window, or the side of one control.
  for (const left of [home, min, max - width, ...taken.flatMap((box) => [box.left - TOAST_CONTROL_GAP_PX - width, box.right + TOAST_CONTROL_GAP_PX])]) {
    if (fits(left) && (best === null || Math.abs(left - home) < Math.abs(best - home))) best = left;
  }
  return best;
}

/**
 * Where `box` covers none of the controls: its own place, else beside them on the same line, else the
 * lowest line above that has room. `controlsAcross` answers the
 * controls that cross a band; it is asked once per line tried. Null when no line down to `ceiling` px
 * from the top has room.
 */
export function clearToastPlace(
  box: ToastBox,
  window: { left: number; width: number },
  controlsAcross: (top: number, bottom: number) => readonly ToastBox[],
  ceiling = TOAST_CONTROL_GAP_PX,
): ToastMove | null {
  const width = box.right - box.left;
  const height = box.bottom - box.top;
  for (let top = box.top; top >= ceiling;) {
    const taken = controlsAcross(top - TOAST_CONTROL_GAP_PX, top + height + TOAST_CONTROL_GAP_PX);
    const left = nearestFreeLeft(box.left, width, window.left + TOAST_CONTROL_GAP_PX, window.width - TOAST_CONTROL_GAP_PX, taken);
    if (left !== null) return { shift: Math.round(left - box.left), lift: Math.round(box.top - top) };
    const next = Math.max(...taken.map((control) => control.top - TOAST_CONTROL_GAP_PX - height).filter((above) => above < top - 1));
    if (!Number.isFinite(next)) break;
    top = next;
  }
  return null;
}

const CONTROLS =
  'button, a[href], input, textarea, select, summary, [contenteditable="true"], [role="button"], [role="tab"], [role="option"], [role="menuitem"], [role="switch"], [role="checkbox"], [role="radio"], [role="slider"], [role="treeitem"]';

interface SeenThing extends ToastBox {
  /** A scroll moves it, or its own text when it is a page to write on, so a toast over it can be got round. */
  scrolls: boolean;
  /** Words to read, of which a heading names what stands under it. */
  kind: 'control' | 'heading' | 'words';
}

/** The part of a control, or of the words `own` measures in it, that a person can see: cut by every ancestor that clips it, or null. */
function seenBox(control: HTMLElement, kind: SeenThing['kind'], own: DOMRect = control.getBoundingClientRect()): SeenThing | null {
  const { left, top, right, bottom } = own;
  const isPageToWriteOn = control.matches('textarea, [contenteditable="true"]') && bottom - top > window.innerHeight * TOAST_FLOOR_MAX_SHARE;
  const seen = { left, top, right, bottom, scrolls: isPageToWriteOn, kind };
  if (!control.checkVisibility?.({ opacityProperty: true, visibilityProperty: true })) return null;
  if (control.closest('[inert], [aria-hidden="true"]')) return null;
  for (let node = control.parentElement; node && node !== document.body; node = node.parentElement) {
    const style = window.getComputedStyle(node);
    if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
    if (style.overflowY !== 'hidden' && style.overflowY !== 'clip' && node.scrollHeight > node.clientHeight + 1) seen.scrolls = true;
    const clip = node.getBoundingClientRect();
    seen.left = Math.max(seen.left, clip.left);
    seen.right = Math.min(seen.right, clip.right);
    seen.top = Math.max(seen.top, clip.top);
    seen.bottom = Math.min(seen.bottom, clip.bottom);
    if (seen.right - seen.left < 1 || seen.bottom - seen.top < 1) return null;
  }
  return seen;
}

/** The controls a press could reach: those of the open modal alone while one is up. */
function controlsReader(): (top: number, bottom: number) => SeenThing[] {
  const modals = document.querySelectorAll<HTMLElement>('[aria-modal="true"]');
  const root: ParentNode = modals[modals.length - 1] ?? document;
  const controls = [...root.querySelectorAll<HTMLElement>(CONTROLS)]
    .filter((control) => !control.closest('[data-sonner-toaster]'))
    .map((control) => ({ control, rect: control.getBoundingClientRect() }))
    .filter(({ rect }) => rect.width > 0 && rect.height > 0);
  const seen = new Map<HTMLElement, SeenThing | null>();
  return (top, bottom) => controls.flatMap(({ control, rect }) => {
    if (rect.top >= bottom || rect.bottom <= top) return [];
    if (!seen.has(control)) seen.set(control, seenBox(control, 'control'));
    const box = seen.get(control) ?? null;
    return box && box.top < bottom && box.bottom > top ? [box] : [];
  });
}

/** The words that stand in a band of the page. O(elements that reach into it, with their siblings). */
function wordsIn(top: number, bottom: number): SeenThing[] {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) => {
    if (node instanceof Text) return node.data.trim() === '' ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    if (!(node instanceof HTMLElement) || node.matches('[data-sonner-toaster], [inert], [aria-hidden="true"]')) return NodeFilter.FILTER_REJECT;
    const rect = node.getBoundingClientRect();
    // An element with no box of its own, as one that only groups, still has what it holds.
    const isOutside = rect.height > 0 && (rect.top >= bottom || rect.bottom <= top);
    return isOutside ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
  });
  const words: SeenThing[] = [];
  const range = document.createRange();
  while (walker.nextNode()) {
    const holder = walker.currentNode.parentElement;
    if (!holder) continue;
    range.selectNodeContents(walker.currentNode);
    const seen = seenBox(holder, holder.closest('h1, h2, h3, h4') ? 'heading' : 'words', range.getBoundingClientRect());
    if (seen && seen.top < bottom && seen.bottom > top) words.push(seen);
  }
  return words;
}

/** With no toast standing, takes the last move back, so the next one starts from its own place. */
export function forgetToastMove(): void {
  if (document.querySelector('[data-sonner-toast]')) return;
  document.documentElement.style.removeProperty(TOAST_SHIFT_VAR);
  document.documentElement.style.removeProperty(TOAST_LIFT_VAR);
}

/** Measures the front toast and moves the toaster clear of the controls and words under it. O(controls and the words of the foot) per call. */
export function moveToastClear(): void {
  const toaster = document.querySelector<HTMLElement>('[data-sonner-toaster]');
  const toast = toaster?.querySelector<HTMLElement>('[data-sonner-toast][data-front="true"]');
  // A stack a person has opened stays where they opened it.
  if (!toaster || !toast || toast.dataset.expanded === 'true') return;
  const root = document.documentElement;
  const stood: ToastMove = {
    shift: Number.parseFloat(root.style.getPropertyValue(TOAST_SHIFT_VAR)) || 0,
    lift: Number.parseFloat(root.style.getPropertyValue(TOAST_LIFT_VAR)) || 0,
  };
  // The toast slides in inside its toaster, so its resting box is read from the toaster's edges.
  const lane = toaster.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = toast;
  const left = toaster.dataset.xPosition === 'right' ? lane.right - width : lane.left + (lane.width - width) / 2;
  const now: ToastBox = { left, right: left + width, top: lane.bottom - height, bottom: lane.bottom };
  const area = { left: 0, width: root.clientWidth };
  const controlsAcross = controlsReader();
  const ceiling = root.clientHeight * (1 - TOAST_FLOOR_MAX_SHARE);
  // A dialog over the page is read through its controls: it holds few, and its words stand beside them.
  const words = document.querySelector('[aria-modal="true"]') ? [] : wordsIn(ceiling - TOAST_CONTROL_GAP_PX, root.clientHeight);
  const across = (counts: (thing: SeenThing) => boolean) => (top: number, bottom: number) =>
    [...controlsAcross(top, bottom), ...words.filter((word) => word.top < bottom && word.bottom > top)].filter(counts);
  const placeFor = (box: ToastBox) =>
    clearToastPlace(box, area, across(() => true), ceiling) ??
    clearToastPlace(box, area, across(({ scrolls, kind }) => !scrolls || kind !== 'words'), ceiling) ??
    clearToastPlace(box, area, across(({ scrolls }) => !scrolls)) ??
    HOME;
  const stays = placeFor(now);
  if (stays.shift === 0 && stays.lift === 0) return;
  const move = placeFor({
    left: now.left - stood.shift,
    right: now.right - stood.shift,
    top: now.top + stood.lift,
    bottom: now.bottom + stood.lift,
  });
  root.style.setProperty(TOAST_SHIFT_VAR, `${move.shift}px`);
  root.style.setProperty(TOAST_LIFT_VAR, `${move.lift}px`);
}
