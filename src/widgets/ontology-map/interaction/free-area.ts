/**
 * Measures the space a panel does not cover: the canvas minus covering panels (`computeFreeArea`)
 * and the width they take per side (`measureCanvasInsets`). Where the camera goes lives only in
 * `centerForInsets`. Shape decides the side: a tall panel is a side panel, a wide one a top bar.
 */

import type { Box } from "../dial/dial-shapes";

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** A product-owned inspector may be a camera obstacle even when its content
   * is shorter than the generic side-panel height heuristic. `"room"` is a side given to something
   * beside the map, such as the talk, which stays whatever is chosen. */
  readonly cameraObstacle?: "side-panel" | "room";
}

/** A rectangle taking at least this share of the canvas height is a side panel (an edge-attached product inspector may declare the role): the measured popover is 0.83, the top toolbar never exceeds 0.1. */
export const SIDE_PANEL_HEIGHT_RATIO = 0.6;

/** A rectangle at least this share of the canvas width is a top bar. */
const TOP_BAR_WIDTH_RATIO = 0.6;

/** The least width, px, that a side panel leaves of the map beside the talk. */
const LEAST_ROOM_BESIDE_PANEL = 40;

const right = (r: Rect) => r.x + r.width;
const bottom = (r: Rect) => r.y + r.height;

function intersects(a: Rect, b: Rect): boolean {
  return right(a) > b.x && a.x < right(b) && bottom(a) > b.y && a.y < bottom(b);
}

/** The canvas less the rooms given to something beside the map: a panel that stands against the talk is on the talk's side, wherever that is on the canvas. */
function canvasBesideRooms(canvas: Rect, panels: readonly Rect[]): Rect {
  let left = canvas.x;
  let end = right(canvas);
  for (const room of panels) {
    if (room.cameraObstacle !== "room" || !intersects(room, canvas)) continue;
    if (room.x + room.width / 2 >= canvas.x + canvas.width / 2) end = Math.min(end, room.x);
    else left = Math.max(left, right(room));
  }
  return end > left ? { ...canvas, x: left, width: end - left } : canvas;
}

/**
 * A panel stands on one side of the map; what covers all of it that the talk leaves, as the cover over
 * a map still to be drawn does, is a sheet. Counted as a panel, it left the overview no width at all.
 */
function coversBesideRooms(panel: Rect, besideRooms: Rect): boolean {
  if (panel.cameraObstacle === "room") return false;
  return Math.max(panel.x - besideRooms.x, right(besideRooms) - right(panel)) < LEAST_ROOM_BESIDE_PANEL;
}

function sideOf(panel: Rect, canvas: Rect, besideRooms: Rect): "left" | "right" {
  const { x, width } = panel.cameraObstacle === "room" ? canvas : besideRooms;
  return panel.x + panel.width / 2 >= x + width / 2 ? "right" : "left";
}

/**
 * The canvas with the panels subtracted. A panel that splits the area down the middle (touching neither side) is not
 * subtracted, as it would leave «the centre» undefined; every panel today is edge-attached.
 */
export function computeFreeArea(canvas: Rect, obstacles: readonly Rect[]): Rect {
  let left = canvas.x;
  let rightEdge = right(canvas);
  let top = canvas.y;
  let bottomEdge = bottom(canvas);
  const besideRooms = canvasBesideRooms(canvas, obstacles);

  for (const panel of obstacles) {
    if (!intersects(panel, canvas)) continue;

    const explicitSidePanel = panel.cameraObstacle !== undefined;
    const wideEnough = panel.width >= canvas.width * TOP_BAR_WIDTH_RATIO;
    /*
     * The declaration cannot decide which edge: below `lg` the inspector is a full-width bottom sheet,
     * so measured width settles the edge first, then the declaration.
     */
    const tallEnough =
      (explicitSidePanel && !wideEnough) ||
      panel.height >= canvas.height * SIDE_PANEL_HEIGHT_RATIO;

    if (tallEnough && !wideEnough) {
      if (coversBesideRooms(panel, besideRooms)) continue;
      if (sideOf(panel, canvas, besideRooms) === "right") {
        rightEdge = Math.min(rightEdge, panel.x);
      } else {
        left = Math.max(left, right(panel));
      }
      continue;
    }
    if (wideEnough && !tallEnough) {
      const panelCenter = panel.y + panel.height / 2;
      if (panelCenter >= canvas.y + canvas.height / 2) {
        bottomEdge = Math.min(bottomEdge, panel.y);
      } else {
        top = Math.max(top, bottom(panel));
      }
    }
    // Neither or both (a sheet covering everything, a small island) is not subtracted.
  }

  // If overlapping panels invert the area, fall back to the canvas — «the centre is
  // the screen centre» beats «there is no centre».
  if (rightEdge <= left || bottomEdge <= top) return canvas;
  return { x: left, y: top, width: rightEdge - left, height: bottomEdge - top };
}

/**
 * A tooltip is a hint over the map, not chrome: counted, a chip's hint left open by the focus a
 * closing picker returns narrowed the hex board's room past the one its glide predicted. Radix
 * positions it in a wrapper with the same box, which goes too.
 */
function isTooltip(domElement: Element): boolean {
  if (domElement.closest('[role="tooltip"]')) return true;
  return domElement.hasAttribute('data-radix-popper-content-wrapper') && domElement.firstElementChild?.getAttribute('role') === 'tooltip';
}

/**
 * A menu or popover floats over the map until it closes, and nothing measures again when it does:
 * counted once, its box held names off a side of the map that was already free. The inspector is a
 * popover too, but declares itself a side panel.
 */
function floatsOverMap(domElement: Element): boolean {
  const surface = domElement.closest('[data-transient-surface="menu"], [data-transient-surface="anchored"]');
  return surface !== null && surface.closest('[data-topology-camera-obstacle="side-panel"]') === null;
}

/**
 * Hidden while the canvas is not, or `inert`: a panel on its way out gives its room back at once. The shell prepares the next screen whole in a slot hidden from
 * readers, so a map measuring there counts the panels it will arrive with.
 */
function isHiddenBeside(canvas: Element, domElement: Element): boolean {
  const hidden = domElement.closest('[aria-hidden="true"], [inert]');
  return hidden !== null && !hidden.contains(canvas);
}

const clips = (overflow: string) => overflow === 'hidden' || overflow === 'clip' || overflow === 'auto' || overflow === 'scroll';

/**
 * What of a box its clipping ancestors leave on screen. The chat's dock folds by narrowing a frame
 * round a panel of fixed width: measured whole, the hidden panel covered the map it had just given
 * back, and the map stayed fitted to a stamp beside nothing. O(depth).
 */
function shownRect(domElement: Element, box: DOMRect): Rect | null {
  let { left, top, right: end, bottom: foot } = box;
  let position = getComputedStyle(domElement).position;
  for (let parent = domElement.parentElement; parent && position !== 'fixed'; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    if (position === 'absolute' && style.position === 'static') continue;
    if (clips(style.overflowX) || clips(style.overflowY)) {
      const frame = parent.getBoundingClientRect();
      if (clips(style.overflowX)) [left, end] = [Math.max(left, frame.left), Math.min(end, frame.right)];
      if (clips(style.overflowY)) [top, foot] = [Math.max(top, frame.top), Math.min(foot, frame.bottom)];
      if (end <= left || foot <= top) return null;
    }
    position = style.position;
  }
  return { x: left, y: top, width: end - left, height: foot - top };
}

/**
 * Measures from the DOM what covers the canvas. Hidden, zero-size, near-transparent, collapsed
 * or `aria-hidden` boxes are skipped, as are the canvas's ancestors and descendants. A modal is
 * not a panel, nor is a tooltip, a menu or a popover; `data-topology-camera-obstacle="none"` opts a non-modal
 * transient surface out.
 */
export function collectCanvasObstacles(
  canvas: Element,
  canvasRect: Rect,
  /** The smallest side counted. 40 keeps the camera to panels and bars; the hex board's router asks for smaller (the folded INDEX tab is 26 px wide). */
  { minSide = 40 }: { minSide?: number } = {},
): Rect[] {
  const out: Rect[] = [];
  const MIN_SIDE = minSide;
  for (const domElement of canvas.ownerDocument.querySelectorAll('body *')) {
    if (domElement === canvas || canvas.contains(domElement) || domElement.contains(canvas)) continue;
    const box = domElement.getBoundingClientRect();
    if (box.width < MIN_SIDE || box.height < MIN_SIDE) continue;
    if (box.right <= canvasRect.x || box.left >= canvasRect.x + canvasRect.width) continue;
    if (box.bottom <= canvasRect.y || box.top >= canvasRect.y + canvasRect.height) continue;
    if (domElement.closest('details:not([open])')) continue;
    // Screen-reader-only content is clipped to a pixel: its children report their full boxes
    // but cover nothing (the hex board's tile list is 40 buttons down the canvas's left edge).
    if (domElement.closest('.sr-only')) continue;
    if (isHiddenBeside(canvas, domElement)) continue;
    if (domElement.closest('[aria-modal="true"], [data-topology-camera-obstacle="none"]')) continue;
    if (isTooltip(domElement) || floatsOverMap(domElement)) continue;
    const style = getComputedStyle(domElement);
    if (style.visibility === 'hidden' || style.display === 'none') continue;
    if (Number(style.opacity) < 0.05) continue;
    const declared = domElement.getAttribute("data-topology-camera-obstacle");
    const cameraObstacle = declared === "side-panel" || declared === "room" ? declared : undefined;
    // Keep outer geometry without losing an explicit panel's role.
    if (out.some((r) => (!cameraObstacle || r.cameraObstacle === cameraObstacle) && r.x <= box.x && r.y <= box.y && r.x + r.width >= box.right && r.y + r.height >= box.bottom)) {
      continue;
    }
    const shown = shownRect(domElement, box);
    if (shown === null || shown.x + shown.width <= canvasRect.x || shown.x >= canvasRect.x + canvasRect.width) continue;
    if (shown.y + shown.height <= canvasRect.y || shown.y >= canvasRect.y + canvasRect.height) continue;
    if (shown.width < MIN_SIDE || shown.height < MIN_SIDE) continue;
    out.push({
      ...shown,
      ...(cameraObstacle ? { cameraObstacle } : {}),
    });
  }
  return out;
}

/**
 * Measures the canvas's left and right insets, to feed the insets the camera maths already uses: the tokens are static
 * while the real geometry varies with state (1512×982: the tokens reserve 78/120, the panels take 324/0 before selection
 * and 0/384 after). Top and bottom stay unmeasured: they are layout promises (the tool lane; label space reserved from
 * `LABEL_OFFSET`), not covering panels. The larger of measurement and token wins, so width reserved for another reason is not lost.
 */
export interface CanvasInsets {
  left: number;
  right: number;
}

/** The canvas side a covering box stands on as a side panel among `panels`, or null for a bar, a sheet or an island. */
export function sidePanelSide(panel: Rect, canvasRect: Rect, panels: readonly Rect[]): "left" | "right" | null {
  const explicitSidePanel = panel.cameraObstacle !== undefined;
  const tall =
    explicitSidePanel || panel.height >= canvasRect.height * SIDE_PANEL_HEIGHT_RATIO;
  const wide = panel.width >= canvasRect.width * TOP_BAR_WIDTH_RATIO;
  if (!tall || wide) return null;
  const besideRooms = canvasBesideRooms(canvasRect, panels);
  return coversBesideRooms(panel, besideRooms) ? null : sideOf(panel, canvasRect, besideRooms);
}

export function measureCanvasInsets(canvas: Element, canvasRect: Rect, panels: readonly Rect[] = collectCanvasObstacles(canvas, canvasRect)): CanvasInsets {
  let left = 0;
  let right = 0;
  for (const panel of panels) {
    const side = sidePanelSide(panel, canvasRect, panels);
    if (side === "right") right = Math.max(right, canvasRect.x + canvasRect.width - panel.x);
    else if (side === "left") left = Math.max(left, panel.x + panel.width - canvasRect.x);
  }
  return { left: Math.round(left), right: Math.round(right) };
}

/** A declared fit obstacle that is really on screen — the same discipline as `collectCanvasObstacles`. */
function isShownObstacle(canvas: Element, domElement: Element, box: DOMRect): boolean {
  if (box.width <= 0 || box.height <= 0) return false;
  if (domElement.closest('details:not([open])') || isHiddenBeside(canvas, domElement)) return false;
  const style = getComputedStyle(domElement);
  return style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) >= 0.05;
}

/**
 * Chrome standing in a column on one edge of the canvas: how far in it reaches and the span it covers,
 * or `null`. The rail tiles and folded INDEX tab are under the 40px floor of
 * `collectCanvasObstacles`, so each declares itself with `data-map-fit-obstacle` (`left` or `right`).
 */
export interface EdgeFitObstacle {
  /** How far in from its edge of the canvas the column reaches, px. */
  reach: number;
  /** The span it covers, from the canvas's top, px. */
  top: number;
  bottom: number;
}

export function measureEdgeFitObstacle(canvas: Element, side: "left" | "right"): EdgeFitObstacle | null {
  const c = canvas.getBoundingClientRect();
  if (c.width <= 0 || c.height <= 0) return null;
  let found: EdgeFitObstacle | null = null;
  for (const domElement of canvas.ownerDocument.querySelectorAll(`[data-map-fit-obstacle="${side}"]`)) {
    const box = domElement.getBoundingClientRect();
    if (!isShownObstacle(canvas, domElement, box)) continue;
    if (box.right <= c.left || box.left >= c.right || box.bottom <= c.top || box.top >= c.bottom) continue;
    const reach = side === "right" ? c.right - box.left : box.right - c.left;
    const top = box.top - c.top;
    const bottom = box.bottom - c.top;
    found =
      found === null
        ? { reach, top, bottom }
        : { reach: Math.max(found.reach, reach), top: Math.min(found.top, top), bottom: Math.max(found.bottom, bottom) };
  }
  return found === null
    ? null
    : { reach: Math.round(found.reach), top: Math.round(found.top), bottom: Math.round(found.bottom) };
}

/**
 * How far in from the canvas's right edge the talk reaches, or 0. It stays when a concept's panel
 * folds, so a fit made without that panel still leaves its room. Read from the room the page holds
 * for the talk: the panel is drawn by code that comes after the map's first fit.
 */
export function measureTalkReach(canvas: Element): number {
  const c = canvas.getBoundingClientRect();
  let reach = 0;
  for (const room of canvas.ownerDocument.querySelectorAll('[data-talk-room]')) {
    const box = room.getBoundingClientRect();
    if (!isShownObstacle(canvas, room, box) || box.left >= c.right || box.right <= c.left) continue;
    reach = Math.max(reach, c.right - box.left);
  }
  return Math.round(reach);
}

/** The side panels' widths the camera reads, and the chrome no canvas name may be drawn under. */
export interface PanelInsets extends CanvasInsets {
  nameObstacles?: readonly Box[];
}

/** The pointer-taking islands of a pass-through lane: what of a wide tool row the reader can see. */
function laneControls(lane: Element): Element[] {
  const out: Element[] = [];
  for (const domElement of lane.querySelectorAll("*")) {
    const parent = domElement.parentElement;
    if (parent && getComputedStyle(domElement).pointerEvents !== "none" && getComputedStyle(parent).pointerEvents === "none") out.push(domElement);
  }
  return out;
}

/** Whether `outer` holds `inner`, to the pixel: a pass-through lane holds the panel walk's box for it. */
function holds(outer: DOMRect, inner: Rect): boolean {
  return outer.left <= inner.x + 1 && outer.top <= inner.y + 1 && outer.right >= inner.x + inner.width - 1 && outer.bottom >= inner.y + inner.height - 1;
}

/**
 * Canvas boxes a name must stay out of: each side panel on a `sides` side, widened to its canvas
 * edge so the gap beside the rail counts too; the edge columns; and the chrome declared
 * `data-map-name-obstacle`: the element itself (the key), or with `controls` each island of a
 * pass-through lane (the tool row). A pass-through lane standing as a side panel (the INDEX slot,
 * as tall as its column, its panel ending well above) counts as its islands alone, each widened
 * to the lane's edge: its empty rest covers nothing a reader can see. `measured` passes a
 * `collectCanvasObstacles` walk already made for this canvas. O(elements over the canvas).
 */
export function measureNameObstacles(canvas: Element, sides: { left: boolean; right: boolean }, measured?: readonly Rect[]): Box[] {
  const c = canvas.getBoundingClientRect();
  if (c.width <= 0 || c.height <= 0) return [];
  const canvasRect: Rect = { x: c.left, y: c.top, width: c.width, height: c.height };
  const lanes: DOMRect[] = [];
  for (const lane of canvas.ownerDocument.querySelectorAll('[data-map-name-obstacle="controls"]')) lanes.push(lane.getBoundingClientRect());
  const out: Box[] = [];
  const widened = (side: "left" | "right", minX: number, maxX: number, minY: number, maxY: number): Box =>
    side === "left" ? { minX: 0, maxX, minY, maxY } : { minX, maxX: c.width, minY, maxY };
  const panels = measured ?? collectCanvasObstacles(canvas, canvasRect);
  for (const panel of panels) {
    const side = sidePanelSide(panel, canvasRect, panels);
    if (side === null || !sides[side]) continue;
    if (lanes.some((lane) => holds(lane, panel))) continue;
    out.push(widened(side, panel.x - c.left, panel.x + panel.width - c.left, panel.y - c.top, panel.y + panel.height - c.top));
  }
  for (const side of ["left", "right"] as const) {
    const edge = measureEdgeFitObstacle(canvas, side);
    if (edge) out.push(side === "left" ? { minX: 0, maxX: edge.reach, minY: edge.top, maxY: edge.bottom } : { minX: c.width - edge.reach, maxX: c.width, minY: edge.top, maxY: edge.bottom });
  }
  for (const declared of canvas.ownerDocument.querySelectorAll("[data-map-name-obstacle]")) {
    const controls = declared.getAttribute("data-map-name-obstacle") === "controls";
    const parts = controls ? laneControls(declared) : [declared];
    const lane = declared.getBoundingClientRect();
    const laneSide = controls ? sidePanelSide({ x: lane.left, y: lane.top, width: lane.width, height: lane.height }, canvasRect, panels) : null;
    for (const domElement of parts) {
      const box = domElement.getBoundingClientRect();
      if (!isShownObstacle(canvas, domElement, box) || box.right <= c.left || box.left >= c.right || box.bottom <= c.top || box.top >= c.bottom) continue;
      const minX = box.left - c.left;
      const maxX = box.right - c.left;
      const minY = box.top - c.top;
      const maxY = box.bottom - c.top;
      if (laneSide !== null && !sides[laneSide]) continue;
      out.push(laneSide !== null ? widened(laneSide, minX, maxX, minY, maxY) : { minX, maxX, minY, maxY });
    }
  }
  return out;
}

const BOTTOM_OBSTACLE_GAP_PX = 8;

/**
 * Bottom height taken by a strip declared with `data-map-fit-obstacle="bottom"`, in px, or 0.
 * The strip declares itself because its size alone does not identify it as a panel.
 */
export function measureBottomFitObstacle(canvas: Element): number {
  const c = canvas.getBoundingClientRect();
  if (c.width <= 0 || c.height <= 0) return 0;
  let reserve = 0;
  for (const domElement of canvas.ownerDocument.querySelectorAll('[data-map-fit-obstacle="bottom"]')) {
    const box = domElement.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) continue;
    if (box.right <= c.left || box.left >= c.right || box.bottom <= c.top || box.top >= c.bottom) continue;
    reserve = Math.max(reserve, c.bottom - box.top + BOTTOM_OBSTACLE_GAP_PX);
  }
  return Math.round(reserve);
}
