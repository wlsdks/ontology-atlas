/**
 * The camera that frames an example map: it scales a drawing laid out in its own units to fill a
 * box, keeping every mark and name inside it with even margins. Names keep their pixel size while
 * places spread, so the fit is searched rather than solved. O(n · FIT_STEPS) per axis.
 */

/** A mark on one axis: its place in the drawing's units, and the pixels it covers before and after it. */
export interface AxisExtent {
  at: number;
  before: number;
  after: number;
}

export interface AxisFit {
  /** Pixels per unit. */
  scale: number;
  /** Where unit zero lands, in pixels. */
  offset: number;
}

const FIT_STEPS = 40;

/** The pixels a set of marks spans at `scale`: from the first one's leading edge to the last one's trailing edge. */
function spanAt(marks: readonly AxisExtent[], scale: number): { start: number; end: number } {
  let start = Infinity;
  let end = -Infinity;
  for (const mark of marks) {
    start = Math.min(start, mark.at * scale - mark.before);
    end = Math.max(end, mark.at * scale + mark.after);
  }
  return { start, end };
}

/** The largest scale whose span fits `room` pixels, by bisection; the span only grows with the scale. */
function largestScale(marks: readonly AxisExtent[], room: number): number {
  const fits = (scale: number) => {
    const { start, end } = spanAt(marks, scale);
    return end - start <= room;
  };
  let low = 0;
  let high = 1;
  while (fits(high) && high < 1e6) high *= 2;
  for (let step = 0; step < FIT_STEPS; step += 1) {
    const middle = (low + high) / 2;
    if (fits(middle)) low = middle;
    else high = middle;
  }
  return low;
}

/** The offset that centres the marks' span at `scale` in a box of `size` pixels. */
function centredOffset(marks: readonly AxisExtent[], scale: number, size: number): number {
  const { start, end } = spanAt(marks, scale);
  return (size - (end - start)) / 2 - start;
}

/**
 * Fits a drawing to a `width` x `height` box, `margin` pixels clear at every edge. Each axis fills
 * its room on its own, then neither is allowed to run more than `stretch` times the other's scale,
 * so a drawing keeps its shape within that bound and the spare room becomes even margins.
 */
export function frameDrawing(
  horizontal: readonly AxisExtent[],
  vertical: readonly AxisExtent[],
  width: number,
  height: number,
  margin: number,
  stretch: number,
): { x: AxisFit; y: AxisFit } {
  const fullX = largestScale(horizontal, width - margin * 2);
  const fullY = largestScale(vertical, height - margin * 2);
  const even = Math.min(fullX, fullY);
  const scaleX = Math.min(fullX, even * stretch);
  const scaleY = Math.min(fullY, even * stretch);
  return {
    x: { scale: scaleX, offset: centredOffset(horizontal, scaleX, width) },
    y: { scale: scaleY, offset: centredOffset(vertical, scaleY, height) },
  };
}
