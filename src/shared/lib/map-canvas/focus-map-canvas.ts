export const MAP_CANVAS_SURFACE_ROLE = 'map-canvas';

const MAP_CANVAS_SELECTOR = `[data-surface-role="${MAP_CANVAS_SURFACE_ROLE}"], [data-role="${MAP_CANVAS_SURFACE_ROLE}"]`;

function findMapCanvas(): HTMLElement | null {
  return document.querySelector<HTMLElement>(MAP_CANVAS_SELECTOR);
}

type PendingFocus = { keyboardVisible: boolean; sinceMs: number };
let pending: PendingFocus | null = null;

function focusCanvas(canvas: HTMLElement, keyboardVisible: boolean): void {
  canvas.focus();
  if (keyboardVisible && document.activeElement === canvas) canvas.dataset.keyboardFocus = 'true';
}

function dropPending(event?: Event): void {
  // The key press that asked for the focus may still be on its way through the document.
  if (event && pending && event.timeStamp <= pending.sinceMs) return;
  pending = null;
  document.removeEventListener('keydown', dropPending, true);
  document.removeEventListener('pointerdown', dropPending, true);
}

/**
 * Focuses the map canvas, or, when no map is drawn yet, the canvas that mounts next: the map's
 * canvas hands itself to `landMapCanvasFocus` as it mounts. The person's next key or pointer press
 * drops a wait that has not landed, so focus never moves later than the action that asked for it.
 */
export function focusMapCanvasWhenReady(keyboardVisible = false): () => void {
  if (typeof window === 'undefined') return () => {};
  const canvas = findMapCanvas();
  if (canvas) {
    dropPending();
    focusCanvas(canvas, keyboardVisible);
    return () => {};
  }
  if (!pending) {
    document.addEventListener('keydown', dropPending, true);
    document.addEventListener('pointerdown', dropPending, true);
  }
  const wait: PendingFocus = { keyboardVisible, sinceMs: performance.now() };
  pending = wait;
  return () => {
    if (pending === wait) dropPending();
  };
}

/** The map canvas's ref callback: lands a focus `focusMapCanvasWhenReady` asked for before it mounted. */
export function landMapCanvasFocus(canvas: HTMLElement | null): void {
  if (!canvas || !pending) return;
  const { keyboardVisible } = pending;
  dropPending();
  focusCanvas(canvas, keyboardVisible);
}
