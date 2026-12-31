import type { Box, NameSide, Point } from "../../../../dial/dial-shapes";
import { cutOutDrawnNames, lastDomainDiscs, lastDrawnDiscs, lastDrawnDots, lastDrawnNames, lastDrawnRings, lastDrewOneProject, lastProjectDiscs, lastStandOf } from "../../../../flat-graph/frame";
import type { ArcPath } from "../../../../flat-graph/marks";
import { DRAWN_INK } from "../../../../flat-graph/frame/state";
import type { PlacedName } from "../../../../flat-graph/names/placed-name";
import { readFlatGraphTokens } from "../../../../flat-graph/tokens";
import { labelFontFamily } from "../../../../render/labels";
import type { FrameInputs } from "../../frame-begin";
import { inside, rankTagHalf, type LensDisc } from "../rank-tag";
import { boxAt, type LineScene, type SceneName } from "./line-scene";
import type { EndName } from "./name-seats";
import { lineKey, tellStandsOf, type LensLineSet } from "./line-set";
import { paintLines } from "./paint-lines";
import { planLines, type EndStand, type LensLinePlan } from "./plan-lines";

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
  if (!isStill) set.isArranged = false;
  return { isMoving, isSettled: reducedMotion || !isMoving || now - set.arrivedAt > LONGEST_WAIT_MS };
}

/** Notes the free map: a panel that opens or closes lets everything take its place again. The chrome outside it does not count, as the legend changes its width with what is pointed at. */
function noteFreeMap(set: LensLineSet, free: Box): void {
  const was = set.free;
  if (was && free.minX === was.minX && free.maxX === was.maxX && free.minY === was.minY && free.maxY === was.maxY) return;
  set.free = free;
  set.isArranged = false;
}

/** The end's disc on screen, a ring round it included, so a line stops outside the ring. */
function standingDisc(id: string, rings: ReturnType<typeof lastDrawnRings>, ringPx: number): EndStand | null {
  const stand = lastStandOf(id);
  const ring = stand && rings.find(({ x, y }) => x === stand.x && y === stand.y);
  return stand && ring ? { ...stand, r: Math.max(stand.r, ring.r + ringPx) } : stand;
}

const NAME_SIDES: readonly NameSide[] = ["right", "left", "below", "above"];
const TITLE_SIDES: readonly NameSide[] = ["below", "above"];

/** An end's name as it may stand round its disc at `at`. */
function endNameOf({ id, role, align, dy, box }: PlacedName, at: Point): EndName {
  const drawn: NameSide = align === "left" ? "right" : align === "right" ? "left" : dy > 0 ? "below" : "above";
  const reach = { right: box.minX, left: -box.maxX, below: box.minY, above: -box.maxY }[drawn];
  return { id, at: { x: at.x, y: at.y }, width: box.maxX - box.minX, height: box.maxY - box.minY, reach, drawn, sides: role === "domain" ? TITLE_SIDES : NAME_SIDES };
}

/** The names the frame drew: those of the lines' ends that may change side, and every other. */
function namesAmong(lit: ReadonlyMap<string, LensDisc>, selectedId: string | null): { names: SceneName[]; ends: EndName[] } {
  const names: SceneName[] = [];
  const ends: EndName[] = [];
  for (const { name, x, y, ink, fading } of lastDrawnNames()) {
    if (fading || ink < DRAWN_INK) continue;
    const { id, role, box, dx, dy } = name;
    const disc = lit.get(id);
    const isConcept = role === "capability" || role === "element";
    const maySit = disc !== undefined && !name.leader && id !== selectedId;
    const titled = maySit && role === "units" ? ends.find((end) => end.id === id) : undefined;
    if (maySit && (isConcept || (role === "domain" && lastDrewOneProject()))) ends.push(endNameOf(name, disc));
    else if (titled) titled.withCensus = { width: Math.max(titled.width, box.maxX - box.minX), height: box.maxY - titled.reach };
    else names.push({ id, isLit: disc !== undefined, isTitle: !isConcept, box: { minX: x - dx + box.minX, maxX: x - dx + box.maxX, minY: y - dy + box.minY, maxY: y - dy + box.maxY } });
  }
  return { names, ends };
}

function drawnMarks(): readonly LensDisc[] {
  return [...lastDrawnDiscs(), ...lastDomainDiscs(), ...lastProjectDiscs(), ...lastDrawnDots()];
}

/** A disc is met as it stands at rest, so one that grows under the pointer moves nothing. */
function meetsDrawnDisc(own: string, hits: (disc: LensDisc) => boolean): boolean {
  const isMet = (disc: LensDisc) => disc.id !== own && hits(disc) && hits({ ...disc, r: lastStandOf(disc.id)?.restR ?? disc.r });
  return lastDrawnDiscs().some(isMet) || lastDomainDiscs().some(isMet) || lastProjectDiscs().some(isMet);
}

/** Whether every end, and the chosen line's number where it has one, stands in the free map. */
function isInSight(ends: readonly string[], { set, numbers }: LensLinePlan, stands: ReadonlyMap<string, EndStand>, free: Box): boolean {
  const chosen = set.lines.find((line) => lineKey(line) === set.chosen);
  if (chosen && chosen.number !== null && !numbers.some(({ key }) => key === set.chosen)) return false;
  return ends.every((id) => {
    const stand = stands.get(id);
    return stand === undefined || inside(boxAt(stand, stand.restR), free);
  });
}

/** Answers what a choice wants to see, once the lines stand where the camera left them. */
function lookForWanted(plan: LensLinePlan, stands: ReadonlyMap<string, EndStand>, free: Box): void {
  const { set } = plan;
  const { wanted } = set.sight;
  if (wanted === null || !set.isArranged) return;
  set.sight.wanted = null;
  if (isInSight(wanted.ends, plan, stands, free)) wanted.keep();
  else wanted.show();
}

/** What the next frame's names give way to: any dim name to the boxes, a title to the lines too. */
export interface LineRoom {
  boxes: readonly Box[];
  paths: readonly ArcPath[];
}

/** Paints the lens's lines over the Flat graph the frame just drew, and answers what the next frame's names give way to. O(names + marks). */
export function paintLineOverlay(frame: FrameInputs, set: LensLineSet, { ramp, isOpen, free, tagRadiusPx }: { ramp: number; isOpen: boolean; free: Box; tagRadiusPx: number }): LineRoom {
  const { paint, inks } = readFlatGraphTokens();
  const rings = lastDrawnRings();
  const stands = new Map<string, EndStand>();
  for (const { from, to } of set.lines) for (const id of [from, to]) {
    const disc = id === null || stands.has(id) ? null : standingDisc(id, rings, paint.selectedRingPx);
    if (id !== null && disc) stands.set(id, disc);
  }
  const lit = new Map([...stands.values()].map((stand) => [stand.id, { id: stand.id, x: stand.x, y: stand.y, r: stand.restR }]));
  const obstacles = frame.panelInsets?.nameObstacles;
  noteFreeMap(set, free);
  const { names, ends } = namesAmong(lit, frame.focusedNodeId);
  let marks: readonly LensDisc[] | null = null;
  let domainIds: ReadonlySet<string> | null = null;
  const scene: LineScene = {
    free, obstacles, names, litDiscs: [...lit.values()],
    discs: () => (marks ??= drawnMarks()), domainIds: () => (domainIds ??= new Set(lastDomainDiscs().map(({ id }) => id))), meetsDisc: meetsDrawnDisc, half: rankTagHalf(paint.capNamePx),
  };
  const plan = planLines({
    set, scene, ends, stands, ramp, ...cameraState(set, frame), pointed: frame.hoveredNodeId,
    restInk: paint.restHue, nameGapPx: paint.nameGapPx, now: frame.now, reducedMotion: frame.reducedMotion,
  });
  paintLines(frame.ctx, plan, {
    warning: inks.warning, ground: frame.tokens.canvasBgNear, namePx: paint.capNamePx, outlinePx: paint.selectedRingPx,
    tagRadiusPx, fontFamily: labelFontFamily(),
  }, () => cutOutDrawnNames(frame.ctx, paint.namePadPx));
  lastPlan = isOpen ? plan : null;
  if (isOpen) {
    tellStandsOf(set, stands);
    lookForWanted(plan, stands, free);
  }
  return { boxes: plan.yieldBoxes, paths: plan.curves.map(({ key }) => set.held.get(key)!.still) };
}
