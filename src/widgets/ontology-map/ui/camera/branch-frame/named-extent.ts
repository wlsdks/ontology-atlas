import { cachedGraphAttention } from "../../../flat-graph/attention";
import { readFlatGraphTokens } from "../../../flat-graph/tokens";
import { createMeasureText } from "../../../dial/fit";
import { labelFontFamily } from "../../../render/labels";
import type { OntologyMapTokens } from "../../../tokens/read-map-tokens";
import { NAMED_EXTENT_FIT } from "../../world/framing/dial-world-framing";
import type { Bounds, TopologyWorld } from "../../world/topology-world";
import { computeOverviewCameraTarget } from "../target/fit-targets";
import { graphSelectionZoom } from "./graph-selection-zoom";
import { staleBound } from "./selection-margin";

/** Bisection steps between the scale names shrink a drawing to and the one it takes without them: under a pixel at map sizes. */
const FIT_STEPS = 16;
/** Times the room a changed side leaves over is measured: a fit past its largest scale shows it from the second. */
const SPARE_STEPS = 4;
/** The least share of the scale without names that one with them is looked for at. */
const LEAST_SHARE = 0.1;

/**
 * What a map that shows all it holds covers, the names of its concepts included, in world units. A name
 * keeps its size on screen, so what it covers in the world depends on the scale it is seen at: `extentAt`
 * answers for one scale, `fitScale` is the scale a fit of some bounds takes. Answers the bounds whose fit
 * is the largest scale at which the names still fit, so whoever fits them needs to know nothing of names.
 */
export function namedExtentOf(plain: Bounds, extentAt: (scale: number) => Bounds, fitScale: (bounds: Bounds) => number): Bounds {
  const most = fitScale(plain);
  const holds = (scale: number) => fitScale(extentAt(scale)) >= scale;
  let scale = most;
  if (!holds(most)) {
    let fits = most * LEAST_SHARE;
    let fails = most;
    for (let i = 0; i < FIT_STEPS; i += 1) {
      const mid = (fits + fails) / 2;
      if (holds(mid)) fits = mid;
      else fails = mid;
    }
    scale = fits;
  }
  const at = extentAt(scale);
  // A name that changes sides leaves room over at the scale before it; the room stays, so the names stand as weighed.
  const cx = (at.minX + at.maxX) / 2;
  const cy = (at.minY + at.maxY) / 2;
  const half = { x: (at.maxX - at.minX) / 2, y: (at.maxY - at.minY) / 2 };
  let spare = 1;
  const grown = (by: number): Bounds => ({ minX: cx - half.x * by, maxX: cx + half.x * by, minY: cy - half.y * by, maxY: cy + half.y * by });
  // A fit held at its largest scale tells less than the whole room left over, so it is asked again.
  for (let i = 0; i < SPARE_STEPS && scale < most; i += 1) {
    const more = fitScale(grown(spare)) / scale;
    if (more <= 1) break;
    spare *= more;
  }
  return spare === 1 ? at : grown(spare);
}

/**
 * Has `world` keep the room its names take with `selected` read, in a viewport of that size, for every fit
 * that shows all of it. Nothing without a selection or a Flat graph, where the overview's own room stands.
 */
export function holdNamedExtent(world: TopologyWorld, selected: string | null, viewport: { width: number; height: number }, tokens: OntologyMapTokens): void {
  const dial = world.dial;
  const layout = dial?.scene.graph;
  if (!dial || !layout || selected === null || !world.nodeById.has(selected) || viewport.width <= 0 || viewport.height <= 0) return;
  const { model } = dial;
  const paint = readFlatGraphTokens().paint;
  const attention = cachedGraphAttention(model, selected, true);
  const all = new Set(world.nodeById.keys());
  const measureText = createMeasureText();
  const extentAt = (scale: number): Bounds => {
    const marks = graphSelectionZoom({
      model, layout, paint, attention, labels: dial.labels ?? null, measureText, fontFamily: labelFontFamily(),
      elementLabel: (id) => world.nodeById.get(id)?.label ?? null, staleByDomain: staleBound(model),
      medianElementPitch: dial.scene.medianElementPitch, hubCaption: null, near: all, framed: all,
      domainId: model.domainOf.get(selected) ?? null, entryScale: scale, maxScale: scale,
    }).marksAt(scale);
    return {
      minX: Math.min(...marks.map((m) => m.x + m.box.minX / scale)), maxX: Math.max(...marks.map((m) => m.x + m.box.maxX / scale)),
      minY: Math.min(...marks.map((m) => m.y + m.box.minY / scale)), maxY: Math.max(...marks.map((m) => m.y + m.box.maxY / scale)),
    };
  };
  const fitScale = (bounds: Bounds) => computeOverviewCameraTarget(bounds, viewport.width, viewport.height, tokens, world.nodes.length, NAMED_EXTENT_FIT).tscale;
  dial.namedExtent = namedExtentOf(world.bounds, extentAt, fitScale);
}
