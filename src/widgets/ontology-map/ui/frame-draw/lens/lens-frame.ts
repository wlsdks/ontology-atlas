import type { Box, DialFrameInput } from "../../../dial/dial-shapes";
import { createMeasureText } from "../../../dial/fit";
import { lastDrawnDiscs, lastDrawnNames, lastDrawnRings } from "../../../flat-graph/frame";
import { readFlatGraphTokens } from "../../../flat-graph/tokens";
import { labelFontFamily } from "../../../render/labels";
import type { FrameInputs } from "../frame-begin";
import { lensInkOf, lensRamp, type MapLensView } from "./lens-view";
import { paintLensMarks, planLensMarks, type LensDisc, type LensName, type LensPlan } from "./paint-lens";

const measure = createMeasureText();
const NO_LENS: Pick<DialFrameInput, "lensInk" | "lensDim"> = Object.freeze({});
let lastPlan: LensPlan | null = null;

/** What the last Flat frame drew for the lens, or null when no lens drew: for the browser probe. */
export function lastLensPlan(): LensPlan | null {
  return lastPlan;
}

function openLens(frame: FrameInputs): { view: MapLensView; ramp: number } | null {
  const view = frame.dial?.lens ?? null;
  if (view === null) return null;
  const ramp = lensRamp(view, frame.now, frame.reducedMotion);
  return ramp > 0.001 ? { view, ramp } : null;
}

/**
 * The lens's share of the Flat graph's ink for this frame: the concepts it does not count sink to
 * the lens rest alpha on its ramp. Nothing when no lens is open or it counts nothing.
 */
export function lensDialInput(frame: FrameInputs): Pick<DialFrameInput, "lensInk" | "lensDim"> {
  const open = openLens(frame);
  if (open === null || open.view.marks.size === 0) return NO_LENS;
  const { view, ramp } = open;
  const rest = frame.tokens.pathRestAlpha;
  return { lensInk: (id) => lensInkOf(view, ramp, rest, id), lensDim: 1 - ramp * (1 - rest) };
}

/** Paints the lens's counts and ranks over the Flat graph the frame just drew. O(drawn names + discs). */
export function paintLensOverlay(frame: FrameInputs, free: Box): void {
  const open = openLens(frame);
  if (open === null) {
    lastPlan = null;
    return;
  }
  const { view, ramp } = open;
  const names: LensName[] = [];
  for (const n of lastDrawnNames()) {
    if (n.fading || !view.marks.has(n.name.id)) continue;
    const ox = n.x - n.name.dx;
    const oy = n.y - n.name.dy;
    const { box } = n.name;
    names.push({ id: n.name.id, y: n.y, box: { minX: ox + box.minX, maxX: ox + box.maxX, minY: oy + box.minY, maxY: oy + box.maxY }, font: n.name.font, color: n.color, ink: n.ink, halo: n.halo });
  }
  const graph = readFlatGraphTokens();
  const rings = lastDrawnRings();
  const discs: LensDisc[] = [];
  for (const d of lastDrawnDiscs()) {
    if (!view.marks.has(d.id)) continue;
    // A selected or agent-focused mark is as wide as its ring: the rank stands outside it.
    let r = d.r;
    for (const ring of rings) if (ring.x === d.x && ring.y === d.y) r = Math.max(r, ring.r + graph.paint.selectedRingPx);
    discs.push(r === d.r ? d : { id: d.id, x: d.x, y: d.y, r });
  }
  const tokens = {
    warning: graph.inks.warning, halo: graph.inks.halo, ground: frame.tokens.canvasBgNear, name: graph.inks.name,
    namePx: graph.paint.capNamePx, nameGapPx: graph.paint.nameGapPx, nameHaloPx: graph.paint.nameHaloPx, fontFamily: labelFontFamily(),
  };
  lastPlan = planLensMarks({
    view, ramp, now: frame.now, reducedMotion: frame.reducedMotion, names, discs, measure,
    free, obstacles: frame.panelInsets?.nameObstacles, tokens,
  });
  paintLensMarks(frame.ctx, lastPlan, tokens);
}
