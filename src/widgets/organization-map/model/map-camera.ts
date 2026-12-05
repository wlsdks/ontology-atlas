import type { CameraAxes, CameraTarget } from '@/shared/lib/map-canvas/camera/camera';
import type { MapPoint } from './organization-map-input';

/**
 * The camera's geometry: `x, y` is the world point at the viewport's centre, `scale` screen pixels
 * per world unit. Stepping toward a target is the shared camera's (`shared/lib/map-canvas/camera`).
 */

export interface Viewport {
  width: number;
  height: number;
}

export interface CameraView {
  x: number;
  y: number;
  scale: number;
}

export interface WorldBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function viewOf(camera: CameraAxes): CameraView {
  return { x: camera.x.value, y: camera.y.value, scale: camera.scale.value };
}

export function worldToScreen(view: CameraView, viewport: Viewport, point: MapPoint): MapPoint {
  return { x: (point.x - view.x) * view.scale + viewport.width / 2, y: (point.y - view.y) * view.scale + viewport.height / 2 };
}

export function screenToWorld(view: CameraView, viewport: Viewport, point: MapPoint): MapPoint {
  return { x: (point.x - viewport.width / 2) / view.scale + view.x, y: (point.y - viewport.height / 2) / view.scale + view.y };
}

export function boundsOf(points: Iterable<MapPoint>, pad: number): WorldBounds | null {
  let bounds: WorldBounds | null = null;
  for (const p of points) {
    if (!bounds) bounds = { minX: p.x, minY: p.y, maxX: p.x, maxY: p.y };
    else {
      bounds.minX = Math.min(bounds.minX, p.x);
      bounds.minY = Math.min(bounds.minY, p.y);
      bounds.maxX = Math.max(bounds.maxX, p.x);
      bounds.maxY = Math.max(bounds.maxY, p.y);
    }
  }
  if (!bounds) return null;
  return { minX: bounds.minX - pad, minY: bounds.minY - pad, maxX: bounds.maxX + pad, maxY: bounds.maxY + pad };
}

/** Screen pixels at each edge that floating tools cover. */
export interface CoveredEdges {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const NOTHING_COVERED: CoveredEdges = { left: 0, top: 0, right: 0, bottom: 0 };

/**
 * The target that shows all of `bounds` inside the viewport less what `covered` covers at each edge
 * and `marginPx` on each side, centred in that free ground.
 */
export function fitTarget(bounds: WorldBounds, viewport: Viewport, marginPx: number, scaleMax: number, covered: CoveredEdges = NOTHING_COVERED): CameraTarget {
  const width = Math.max(1, bounds.maxX - bounds.minX);
  const height = Math.max(1, bounds.maxY - bounds.minY);
  const scale = Math.min(
    scaleMax,
    Math.max(0.01, (viewport.width - covered.left - covered.right - marginPx * 2) / width),
    Math.max(0.01, (viewport.height - covered.top - covered.bottom - marginPx * 2) / height),
  );
  return {
    tx: (bounds.minX + bounds.maxX) / 2 - (covered.left - covered.right) / 2 / scale,
    ty: (bounds.minY + bounds.maxY) / 2 - (covered.top - covered.bottom) / 2 / scale,
    tscale: scale,
  };
}

/** Zoom the target by `factor` so the world point under `anchor` (screen) stays under it. */
export function zoomTargetAbout(
  target: CameraTarget,
  viewport: Viewport,
  anchor: MapPoint,
  factor: number,
  scaleMin: number,
  scaleMax: number,
): CameraTarget {
  const tscale = Math.min(scaleMax, Math.max(scaleMin, target.tscale * factor));
  const before = screenToWorld({ x: target.tx, y: target.ty, scale: target.tscale }, viewport, anchor);
  return {
    tscale,
    tx: before.x - (anchor.x - viewport.width / 2) / tscale,
    ty: before.y - (anchor.y - viewport.height / 2) / tscale,
  };
}

export function cameraAt(target: CameraTarget): CameraAxes {
  return { x: { value: target.tx, velocity: 0 }, y: { value: target.ty, velocity: 0 }, scale: { value: target.tscale, velocity: 0 } };
}

/** At rest when within half a screen pixel of its target and barely moving. */
export function cameraAtRest(camera: CameraAxes, target: CameraTarget): boolean {
  const scale = camera.scale.value;
  const nearPx = 0.5 / Math.max(scale, 1e-6);
  return (
    Math.abs(camera.x.value - target.tx) < nearPx &&
    Math.abs(camera.y.value - target.ty) < nearPx &&
    Math.abs(camera.scale.value - target.tscale) < 1e-4 * Math.max(1, target.tscale) &&
    Math.abs(camera.x.velocity) * scale < 2 &&
    Math.abs(camera.y.velocity) * scale < 2 &&
    Math.abs(camera.scale.velocity) < 1e-3
  );
}

/**
 * The target that brings every point of `points` (world units, each with the screen radius it is
 * drawn at) into the free ground: the viewport less `coveredRightPx` at the right (the panel),
 * `coveredTopPx` or `coveredBottomPx` (the way card), `coveredLeftPx` (the list) and `marginPx` on
 * each side. `null` when they already lie there, so a press on something in view moves nothing.
 * Pans first; zooms out only as far as the points need to fit, never below `scaleMin`; never zooms
 * in. When they cannot fit even at `scaleMin`, the first point (the pressed document) is centred
 * in the free ground. O(points).
 */
export function revealTarget(
  target: CameraTarget,
  viewport: Viewport,
  coveredRightPx: number,
  marginPx: number,
  points: ReadonlyArray<MapPoint & { radiusPx: number }>,
  scaleMin: number,
  coveredTopPx = 0,
  coveredLeftPx = 0,
  coveredBottomPx = 0,
): CameraTarget | null {
  if (points.length === 0 || viewport.width === 0) return null;
  const free = { left: coveredLeftPx + marginPx, top: coveredTopPx + marginPx, right: viewport.width - coveredRightPx - marginPx, bottom: viewport.height - coveredBottomPx - marginPx };
  if (free.right <= free.left || free.bottom <= free.top) return null;
  const view = { x: target.tx, y: target.ty, scale: target.tscale };
  const inFree = points.every((point) => {
    const at = worldToScreen(view, viewport, point);
    return at.x - point.radiusPx >= free.left && at.x + point.radiusPx <= free.right && at.y - point.radiusPx >= free.top && at.y + point.radiusPx <= free.bottom;
  });
  if (inFree) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let padPx = 0;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
    padPx = Math.max(padPx, point.radiusPx);
  }
  const roomX = free.right - free.left - padPx * 2;
  const roomY = free.bottom - free.top - padPx * 2;
  const fits = Math.min(roomX / Math.max(maxX - minX, 1e-6), roomY / Math.max(maxY - minY, 1e-6));
  const tscale = Math.max(Math.min(target.tscale, fits), Math.min(scaleMin, target.tscale));
  // The centres a camera at `tscale` may take so that [lo, hi] lies within [from, to] on one axis;
  // the nearest to `now` is the least pan. A span the scale was chosen to fit exactly may miss by a
  // rounding error, under a pixel: it is centred. When the span cannot fit, the first point is.
  const axis = (now: number, lo: number, hi: number, from: number, to: number, half: number, first: number) => {
    const least = hi - (to - padPx - half) / tscale;
    const most = lo - (from + padPx - half) / tscale;
    if (least > most && (least - most) * tscale < 1) return (least + most) / 2;
    if (least > most) return first - ((from + to) / 2 - half) / tscale;
    return Math.min(most, Math.max(least, now));
  };
  return {
    tscale,
    tx: axis(target.tx, minX, maxX, free.left, free.right, viewport.width / 2, points[0].x),
    ty: axis(target.ty, minY, maxY, free.top, free.bottom, viewport.height / 2, points[0].y),
  };
}
