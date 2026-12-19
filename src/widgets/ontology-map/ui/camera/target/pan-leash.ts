import { clampPointToPanBounds, computePanBounds, type CameraTarget, type PanBounds } from "@/shared/lib/map-canvas/camera/camera";
import { centerForInsets, readSafeInsets, type SafeInsetTokens } from "./safe-insets";

/**
 * Pan envelope with no focus: around the fit when `cameraPanLeash` is set, else the world bbox
 * plus slack. The leash serves surfaces with no Fit Map control; it takes the fit as its
 * reference, so it does not depend on vault size. With `leash <= 0` the bbox envelope applies.
 */
export function computeUnfocusedPanBounds(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  cameraScale: number,
  tokens: SafeInsetTokens & { cameraPanLeash?: number },
): PanBounds {
  const leash = tokens.cameraPanLeash ?? 0;
  if (!(leash > 0) || !(cameraScale > 0)) return computePanBounds(bounds);
  const insets = readSafeInsets(tokens);
  const { tx: anchorX, ty: anchorY } = centerForInsets(
    (bounds.minX + bounds.maxX) / 2,
    (bounds.minY + bounds.maxY) / 2,
    insets,
    cameraScale,
  );
  return computePanBounds(
    { minX: anchorX, minY: anchorY, maxX: anchorX, maxY: anchorY },
    leash,
  );
}

/**
 * The focused node stays at least this far inside the free area's edge under
 * any pan: room for its ring and its name.
 */
export const FOCUS_LEASH_EDGE_PAD_PX = 120;

/** The focus leash in screen pixels, per axis. */
export interface FocusLeashPx {
  x: number;
  y: number;
}

/**
 * How far, in screen pixels, the camera centre may sit from the focused node on each axis:
 * half the free extent (canvas minus panels and bars) less the edge pad. Sized to the screen,
 * it keeps the subject in frame while letting a wide ego graph be centred in the free area.
 */
export function focusLeashPx(
  viewportWidth: number,
  viewportHeight: number,
  insets: { left: number; right: number; top: number; bottom: number },
): FocusLeashPx {
  const freeHalfX = Math.max(0, viewportWidth - insets.left - insets.right) / 2;
  const freeHalfY = Math.max(0, viewportHeight - insets.top - insets.bottom) / 2;
  return { x: Math.max(0, freeHalfX - FOCUS_LEASH_EDGE_PAD_PX), y: Math.max(0, freeHalfY - FOCUS_LEASH_EDGE_PAD_PX) };
}

/** The leash `computeFocusCameraTarget` aims inside, so the physics holds the same box. */
export function focusTargetLeashPx(tokens: SafeInsetTokens, viewportWidth: number, viewportHeight: number): FocusLeashPx {
  return focusLeashPx(viewportWidth, viewportHeight, readSafeInsets(tokens, viewportWidth, viewportHeight));
}

/** The leash in world units at `scale`: the screen leash, never tighter than the token. */
export function focusLeashWorld(leashPx: number, scale: number, tokenMargin: number): number {
  const floor = Number.isFinite(tokenMargin) ? tokenMargin : 0;
  return scale > 0 ? Math.max(floor, leashPx / scale) : floor;
}

/** The pan box the physics holds a focused camera in: the leash on each axis around the node. */
export function focusPanBounds(
  anchor: { x: number; y: number },
  leashPx: FocusLeashPx | null,
  scale: number,
  tokenMargin: number,
): PanBounds {
  const mx = focusLeashWorld(leashPx?.x ?? 0, scale, tokenMargin);
  const my = focusLeashWorld(leashPx?.y ?? 0, scale, tokenMargin);
  return { minX: anchor.x - mx, maxX: anchor.x + mx, minY: anchor.y - my, maxY: anchor.y + my };
}

/**
 * The focus leash in 3D: the place the cloud draws the node at stays in the area the panels leave free,
 * less the edge pad, and within `tokenMargin` of the canvas centre, or as near to it as that area
 * reaches. O(1).
 */
export function domeFocusPanBounds(
  place: { x: number; y: number },
  viewportWidth: number,
  viewportHeight: number,
  insets: { left: number; right: number; top: number; bottom: number },
  scale: number,
  tokenMargin: number,
): PanBounds {
  const centred = centerForInsets(place.x, place.y, insets, scale);
  const free = focusPanBounds({ x: centred.tx, y: centred.ty }, focusLeashPx(viewportWidth, viewportHeight, insets), scale, 0);
  const near = focusPanBounds(place, null, scale, tokenMargin);
  const least = clampPointToPanBounds(near.minX, near.minY, free);
  const most = clampPointToPanBounds(near.maxX, near.maxY, free);
  return { minX: least.x, minY: least.y, maxX: most.x, maxY: most.y };
}

/**
 * The pan box in 3D with nothing focused: the usual slack past the drawn cloud, cut where a closer zoom
 * or a smaller canvas would leave less than the edge pad of the cloud in view. O(1).
 */
export function domeCloudPanBounds(cloud: PanBounds, viewportWidth: number, viewportHeight: number, scale: number): PanBounds {
  const slack = computePanBounds(cloud);
  const reach = edgePadReach(viewportWidth, viewportHeight, scale);
  return {
    minX: Math.max(slack.minX, cloud.minX - reach.x),
    minY: Math.max(slack.minY, cloud.minY - reach.y),
    maxX: Math.min(slack.maxX, cloud.maxX + reach.x),
    maxY: Math.min(slack.maxY, cloud.maxY + reach.y),
  };
}

/** How far in world units the camera may stand from a point and still draw it the edge pad inside the canvas. */
function edgePadReach(viewportWidth: number, viewportHeight: number, scale: number): { x: number; y: number } {
  return {
    x: Math.max(0, viewportWidth / 2 - FOCUS_LEASH_EDGE_PAD_PX) / scale,
    y: Math.max(0, viewportHeight / 2 - FOCUS_LEASH_EDGE_PAD_PX) / scale,
  };
}

/** The canvas at its new size, and where the concepts are drawn in world units. */
export interface ResizedCanvas {
  width: number;
  height: number;
  places: readonly { x: number; y: number }[];
}

/**
 * Where a camera at `at` stands once the canvas changed size: the same place while any concept is on the
 * canvas, otherwise the least move that draws one the edge pad inside it. O(places).
 */
export function placeShowingAConcept<Place extends { x: number; y: number }>(at: Place, canvas: ResizedCanvas, scale: number): Place | { x: number; y: number } {
  const reach = edgePadReach(canvas.width, canvas.height, scale);
  let nearest: Place | { x: number; y: number } = at;
  let least = Infinity;
  for (const { x, y } of canvas.places) {
    if (Math.abs(x - at.x) * scale <= canvas.width / 2 && Math.abs(y - at.y) * scale <= canvas.height / 2) return at;
    const shown = clampPointToPanBounds(at.x, at.y, { minX: x - reach.x, maxX: x + reach.x, minY: y - reach.y, maxY: y + reach.y });
    const move = Math.hypot(shown.x - at.x, shown.y - at.y);
    if (move < least) [least, nearest] = [move, shown];
  }
  return nearest;
}

/** The least box that holds both. */
export function boundsOfBoth(a: PanBounds, b: PanBounds): PanBounds {
  return { minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY) };
}

/** `bounds` grown just enough to hold the camera at `target`. */
export function panBoundsHolding(bounds: PanBounds, target: CameraTarget): PanBounds {
  return {
    minX: Math.min(bounds.minX, target.tx),
    minY: Math.min(bounds.minY, target.ty),
    maxX: Math.max(bounds.maxX, target.tx),
    maxY: Math.max(bounds.maxY, target.ty),
  };
}

/**
 * Where a 3D target the hand just let go of rests: inside `bounds`, or no farther out than the camera
 * already stood, since a turn carries the box away from a camera that keeps its place.
 */
export function leashReleasedTarget(target: CameraTarget, stood: CameraTarget | null, bounds: PanBounds): CameraTarget {
  const held = clampPointToPanBounds(target.tx, target.ty, stood === null ? bounds : panBoundsHolding(bounds, stood));
  return held.x === target.tx && held.y === target.ty ? target : { ...target, tx: held.x, ty: held.y };
}
