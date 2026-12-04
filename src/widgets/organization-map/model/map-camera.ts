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

/** The target that shows all of `bounds` inside the viewport less `marginPx` on each side. */
export function fitTarget(bounds: WorldBounds, viewport: Viewport, marginPx: number, scaleMax: number): CameraTarget {
  const width = Math.max(1, bounds.maxX - bounds.minX);
  const height = Math.max(1, bounds.maxY - bounds.minY);
  const scale = Math.min(
    scaleMax,
    Math.max(0.01, (viewport.width - marginPx * 2) / width),
    Math.max(0.01, (viewport.height - marginPx * 2) / height),
  );
  return { tx: (bounds.minX + bounds.maxX) / 2, ty: (bounds.minY + bounds.maxY) / 2, tscale: scale };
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
