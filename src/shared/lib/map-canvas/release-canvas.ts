const KEEPS_ATTRIBUTE = 'data-keeps-canvases';

/**
 * Gives up a canvas's pixels now. A canvas out of the document keeps its whole buffer until the
 * collector finds it, which WebKit puts off for minutes: 27.5 MB for the map in a 1728 x 1083
 * window at two pixels a point. One in a screen that is still seen goes with that screen (`keepCanvasesIn`).
 */
export function releaseCanvas(canvas: HTMLCanvasElement | null | undefined): void {
  if (!canvas || canvas.closest(`[${KEEPS_ATTRIBUTE}]`)) return;
  canvas.width = 0;
  canvas.height = 0;
}

/** Keeps the pixels of every canvas laid into `host`, though what drew it is gone, until the answer is called. */
export function keepCanvasesIn(host: HTMLElement): () => void {
  host.setAttribute(KEEPS_ATTRIBUTE, '');
  return () => {
    host.removeAttribute(KEEPS_ATTRIBUTE);
    host.querySelectorAll('canvas').forEach(releaseCanvas);
  };
}
