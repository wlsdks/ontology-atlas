import type { Box, DialFrameInput } from "../../../dial/dial-shapes";
import { createMeasureText } from "../../../dial/fit";
import { lastDrawnDiscs, lastDrawnDots, lastDrawnNames, lastDrawnRings } from "../../../flat-graph/frame";
import { readFlatGraphTokens } from "../../../flat-graph/tokens";
import { labelFontFamily } from "../../../render/labels";
import type { FrameInputs } from "../frame-begin";
import { lensInkOf, lensRamp, type MapLensView } from "./lens-view";
import { lastVisitTags } from "./visit-tags";
import type { LensDisc } from "./rank-tag";
import { lineDrawing } from "./line-drawing";
import type { LineRoom } from "./lines/lines-frame";
import { paintLensMarks, planLensMarks, type LensName, type LensPaintTokens, type LensPlan } from "./paint-lens";

const measure = createMeasureText();
type LensDialInput = Pick<DialFrameInput, "lensInk" | "lensDim" | "lensTails" | "lensNameInk" | "lensNameSides" | "lensTagBoxes" | "lensLinePaths">;
const NO_LENS: LensDialInput = Object.freeze({});
let lastPlan: LensPlan | null = null;
let lineRoom: LineRoom | undefined;
let lastMarksOf: ReadonlyMap<string, unknown> | null = null;

let microRadius: { doc: Document; px: number } | null = null;

/** `--radius-micro`, the corner of the app's micro tags, read once per document: a canvas cannot resolve `var()`. */
function microRadiusPx(): number {
  if (microRadius?.doc !== document) {
    const px = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--radius-micro"));
    microRadius = { doc: document, px: Number.isFinite(px) ? px : 0 };
  }
  return microRadius.px;
}

let lastMarks: { conceptId: string; count: number; rank: number | null }[] | null = null;

/** What the last Flat frame drew for the lens, or null when no lens drew: for the browser probe. */
export function lastLensPlan(): LensPlan | null {
  return lastPlan;
}

/** The marks the last Flat frame drew the lens with, in the order given; null when no lens drew. */
export function lastLensMarks(): { conceptId: string; count: number; rank: number | null }[] | null {
  return lastMarks;
}

function openLens(frame: FrameInputs): { view: MapLensView; ramp: number } | null {
  const view = frame.dial?.lens ?? null;
  if (view === null) return null;
  const ramp = lensRamp(view, frame.now, frame.reducedMotion);
  return ramp > 0.001 ? { view, ramp } : null;
}

/**
 * The recent changes when they are too many to reveal one by one: the frame stays the Flat graph's
 * own, and what did not change sinks as it does under the smaller lens.
 */
function recentDialInput(frame: Pick<FrameInputs, "recentSpotlightActive" | "spotlightRevealActive" | "spotlightIds" | "spotlightSink" | "hoveredNodeId">): LensDialInput {
  if (!frame.recentSpotlightActive || frame.spotlightRevealActive) return NO_LENS;
  return {
    lensInk: (id) => frame.spotlightSink(frame.spotlightIds?.has(id) === true || frame.hoveredNodeId === id),
    lensDim: frame.spotlightSink(false),
  };
}

/**
 * The lens's share of the Flat graph's ink for this frame: the concepts it does not count sink to
 * the lens rest alpha on its ramp. Nothing when no lens is open or it counts nothing.
 */
export function lensDialInput(frame: FrameInputs): LensDialInput {
  const open = openLens(frame);
  if (open === null || open.view.marks.size === 0) {
    const visits = lastVisitTags();
    return visits === null ? recentDialInput(frame) : { ...recentDialInput(frame), lensTagBoxes: visits.map(({ box }) => box) };
  }
  const { view, ramp } = open;
  const rest = frame.tokens.pathRestAlpha;
  const { lines } = view;
  return { lensInk: (id) => lensInkOf(view, ramp, rest, id), lensDim: 1 - ramp * (1 - rest), lensTails: lines?.stands ?? view.tails, lensNameSides: lines?.sides, lensNameInk: rest * ramp, lensTagBoxes: lines ? lineRoom?.boxes : lastPlan?.tagBoxes, lensLinePaths: lines ? lineRoom?.paths : undefined };
}

const occupiedMarks: LensDisc[] = [];

/** This frame's drawn concept marks and visible element dots, in one reused list. O(marks + dots). */
function marksAndDots(discs: readonly (LensDisc & { ink: number })[]): readonly LensDisc[] {
  occupiedMarks.length = 0;
  for (const d of discs) if (d.ink > 0.001) occupiedMarks.push(d);
  for (const d of lastDrawnDots()) if (d.alpha > 0.001) occupiedMarks.push(d);
  return occupiedMarks;
}

/** Paints the lens's lines, or its counts and ranks, over the Flat graph the frame just drew. O(drawn names + discs). */
export function paintLensOverlay(frame: FrameInputs, free: Box, labels: readonly (Box & { nodeId: string })[]): void {
  const open = openLens(frame);
  if (open === null) {
    lastPlan = null;
    lastMarks = null;
    if (lineRoom !== undefined) {
      lineRoom = undefined;
      lineDrawing()?.forgetLinePlan();
    }
    return;
  }
  const { view, ramp } = open;
  if (view.lines !== null) {
    lastPlan = null;
    lastMarks = null;
    lineRoom = lineDrawing()?.paintLineOverlay(frame, view.lines, { ramp, isOpen: view.on, free, tagRadiusPx: microRadiusPx() });
    return;
  }
  if (lastMarks === null || lastMarksOf !== view.marks) {
    lastMarksOf = view.marks;
    lastMarks = [...view.marks.values()].map((m) => ({ conceptId: m.conceptId, count: m.count, rank: m.rank }));
  }
  const names: LensName[] = [];
  for (const n of lastDrawnNames()) {
    if (n.fading || !view.marks.has(n.name.id)) continue;
    const ox = n.x - n.name.dx;
    const oy = n.y - n.name.dy;
    const { box } = n.name;
    const tail = n.name.tail ? { x: n.x + n.name.tail.dx, font: n.name.tail.font } : null;
    names.push({ id: n.name.id, y: n.y, box: { minX: ox + box.minX, maxX: ox + box.maxX, minY: oy + box.minY, maxY: oy + box.maxY }, font: n.name.font, color: n.color, ink: n.ink, halo: n.halo, tail });
  }
  const graph = readFlatGraphTokens();
  const rings = lastDrawnRings();
  const discs: LensDisc[] = [];
  const drawn = lastDrawnDiscs();
  let selection: { x: number; y: number; r: number } | null = null;
  for (const d of drawn) {
    if (!view.marks.has(d.id)) continue;
    // A selected or agent-focused mark is as wide as its ring: the rank stands outside it.
    let r = d.r;
    let ringed = false;
    for (const ring of rings) if (ring.x === d.x && ring.y === d.y) {
      r = Math.max(r, ring.r + graph.paint.selectedRingPx);
      ringed = true;
    }
    // The lens's selection takes the map's selection ring, unless the map already rings it.
    if (d.id === view.selectedId && !ringed) {
      selection = { x: d.x, y: d.y, r: d.r + graph.paint.selectedRingGapPx };
      r = Math.max(r, selection.r + graph.paint.selectedRingPx);
    }
    discs.push(r === d.r ? d : { id: d.id, x: d.x, y: d.y, r });
  }
  const tokens: LensPaintTokens = {
    warning: graph.inks.warning, selection: graph.inks.project, halo: graph.inks.halo, ground: frame.tokens.canvasBgNear, name: graph.inks.name,
    namePx: graph.paint.capNamePx, nameGapPx: graph.paint.nameGapPx, nameHaloPx: graph.paint.nameHaloPx, namePadPx: graph.paint.namePadPx,
    countInk: graph.paint.restHue, outlinePx: graph.paint.selectedRingPx, tagRadiusPx: microRadiusPx(), fontFamily: labelFontFamily(),
  };
  lastPlan = planLensMarks({
    view, ramp, now: frame.now, reducedMotion: frame.reducedMotion, names, discs, measure,
    free, obstacles: frame.panelInsets?.nameObstacles, tokens, occupied: { labels, discs: marksAndDots(drawn) }, selection,
  });
  paintLensMarks(frame.ctx, lastPlan, tokens, measure);
}
