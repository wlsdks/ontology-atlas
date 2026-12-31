import type { Box } from "../../../../dial/dial-shapes";
import { cutOutDrawnNames, lastDomainDiscs, lastDrawnDiscs, lastDrawnDots, lastDrawnNames, lastDrawnRings, lastProjectDiscs, lastStandOf } from "../../../../flat-graph/frame";
import { DRAWN_INK } from "../../../../flat-graph/frame/state";
import { readFlatGraphTokens } from "../../../../flat-graph/tokens";
import { labelFontFamily } from "../../../../render/labels";
import type { FrameInputs } from "../../frame-begin";
import { rankTagHalf, type LensDisc } from "../rank-tag";
import type { LineScene, SceneName } from "./line-scene";
import type { LensLineSet } from "./line-set";
import { paintLines } from "./paint-lines";
import { planLines, type LensLinePlan } from "./plan-lines";

/** The most a frame moves the camera, in screen px and as a share of the zoom, for it to count as landed. */
const STILL_PX = 0.5;
const STILL_ZOOM_SHARE = 0.002;
/** A flight's first frames barely move, so the camera has landed once it has stood for this long. */
const STILL_MS = 120;
/** Lines wait no longer than this for a camera a person keeps moving. */
const LONGEST_WAIT_MS = 1000;

let lastPlan: LensLinePlan | null = null;

/** The lens's lines as the last Flat frame drew them while the lens is open, or null: what a press can meet. */
export function lastLinePlan(): LensLinePlan | null {
  return lastPlan;
}

/** The lens closed or gave way to another: its lines answer nothing while they fade. */
export function forgetLinePlan(): void {
  lastPlan = null;
}

/** Whether the camera moves, and whether it has stood still, or been waited for, long enough for a line to choose its place. */
function cameraState(set: LensLineSet, { camera, now, reducedMotion }: FrameInputs): { isMoving: boolean; isSettled: boolean } {
  const { seen } = set;
  const [x, y, scale] = [camera.x.value, camera.y.value, camera.scale.value];
  const isStill = seen !== null && Math.hypot(x - seen.x, y - seen.y) * scale < STILL_PX && Math.abs(scale - seen.scale) < scale * STILL_ZOOM_SHARE;
  const since = isStill ? seen.since : now;
  set.seen = { x, y, scale, since };
  const isMoving = now - since < STILL_MS;
  return { isMoving, isSettled: reducedMotion || !isMoving || now - set.arrivedAt > LONGEST_WAIT_MS };
}

/** The end's disc on screen, a ring round it included, so a line stops outside the ring. */
function standingDisc(id: string, rings: ReturnType<typeof lastDrawnRings>, ringPx: number): LensDisc | null {
  const stand = lastStandOf(id);
  const ring = stand && rings.find(({ x, y }) => x === stand.x && y === stand.y);
  return stand && ring ? { ...stand, r: Math.max(stand.r, ring.r + ringPx) } : stand;
}

function namesAmong(lit: ReadonlySet<string>): SceneName[] {
  return lastDrawnNames().flatMap(({ name, x, y, ink, fading }) => {
    if (fading || ink < DRAWN_INK) return [];
    const { box, dx, dy } = name;
    return [{ id: name.id, isLit: lit.has(name.id), box: { minX: x - dx + box.minX, maxX: x - dx + box.maxX, minY: y - dy + box.minY, maxY: y - dy + box.maxY } }];
  });
}

function drawnMarks(): readonly LensDisc[] {
  return [...lastDrawnDiscs(), ...lastDomainDiscs(), ...lastProjectDiscs(), ...lastDrawnDots()];
}

/** Paints the lens's lines over the Flat graph the frame just drew, and answers what the next frame's names give way to. O(names + marks). */
export function paintLineOverlay(frame: FrameInputs, set: LensLineSet, { ramp, isOpen, free, tagRadiusPx }: { ramp: number; isOpen: boolean; free: Box; tagRadiusPx: number }): readonly Box[] {
  const { paint, inks } = readFlatGraphTokens();
  const rings = lastDrawnRings();
  const stands = new Map<string, LensDisc>();
  for (const { from, to } of set.lines) for (const id of [from, to]) {
    const disc = id === null || stands.has(id) ? null : standingDisc(id, rings, paint.selectedRingPx);
    if (id !== null && disc) stands.set(id, disc);
  }
  const lit = new Map([...stands.values()].map((disc) => [disc.id, disc]));
  let marks: readonly LensDisc[] | null = null;
  const scene: LineScene = {
    free, obstacles: frame.panelInsets?.nameObstacles, names: namesAmong(new Set(lit.keys())), litDiscs: [...lit.values()],
    discs: () => (marks ??= drawnMarks()), half: rankTagHalf(paint.capNamePx),
  };
  const plan = planLines({
    set, scene, stands, ramp, ...cameraState(set, frame), pointed: frame.hoveredNodeId,
    restInk: paint.restHue, nameGapPx: paint.nameGapPx, now: frame.now, reducedMotion: frame.reducedMotion,
  });
  paintLines(frame.ctx, plan, {
    warning: inks.warning, ground: frame.tokens.canvasBgNear, namePx: paint.capNamePx, outlinePx: paint.selectedRingPx,
    tagRadiusPx, fontFamily: labelFontFamily(),
  }, () => cutOutDrawnNames(frame.ctx, paint.namePadPx));
  lastPlan = isOpen ? plan : null;
  return plan.yieldBoxes;
}
