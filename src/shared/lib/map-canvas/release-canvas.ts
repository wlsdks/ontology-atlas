/**
 * Gives up a canvas's pixels now. A canvas out of the document keeps its whole buffer until the
 * collector finds it, which WebKit puts off for minutes: 27.5 MB for the map in a 1728 x 1083
 * window at two pixels a point.
 */
export function releaseCanvas(canvas: HTMLCanvasElement | null | undefined): void {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}
