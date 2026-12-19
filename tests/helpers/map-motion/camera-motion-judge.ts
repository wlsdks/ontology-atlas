import type { DialProbe } from "../../../src/widgets/ontology-map/dial/dial-shapes";

/** Canvas px the domains' span and centre may differ by from the fit they are compared with. */
const SAME_FIT_PX = 2;
/** The largest share of a return's whole zoom change (or pan, when it keeps its zoom) one painted frame may take at the run's frame pace. */
const FRAME_SHARE_MAX = 0.25;
/** A zoom change, in log units, below which a return is judged on its pan. */
const ZOOM_UNCHANGED_LOG = 1e-3;

/** Where the domains' discs stand in one drawn frame, in canvas px. */
export interface Overview { spanX: number; spanY: number; centreX: number; centreY: number; zoom: number; canvasWidth: number }

/** One frame's camera: `t` in ms, its centre in world units. */
export interface CameraSample { t: number; zoom: number; x: number; y: number }

export function overviewOf(dial: Pick<DialProbe, "clusters" | "discs" | "zoomRatio">, canvasWidth: number): Overview {
  const ids = new Set(dial.clusters.map((c) => c.domainId));
  const discs = dial.discs.filter((d) => d.id !== null && ids.has(d.id));
  const minX = Math.min(...discs.map((d) => d.x - d.r));
  const maxX = Math.max(...discs.map((d) => d.x + d.r));
  const minY = Math.min(...discs.map((d) => d.y - d.r));
  const maxY = Math.max(...discs.map((d) => d.y + d.r));
  return { spanX: maxX - minX, spanY: maxY - minY, centreX: (minX + maxX) / 2, centreY: (minY + maxY) / 2, zoom: dial.zoomRatio, canvasWidth };
}

const describeOverview = (o: Overview) => `domains ${o.spanX.toFixed(1)} x ${o.spanY.toFixed(1)} px about ${o.centreX.toFixed(1)},${o.centreY.toFixed(1)} at zoom ${o.zoom.toFixed(3)} in a ${o.canvasWidth.toFixed(0)} px canvas`;

/** How the overview a return landed on differs from the fit it should be. */
export function sameFitFaults(back: Overview, fit: Overview): string[] {
  const same = back.canvasWidth === fit.canvasWidth
    && Math.abs(back.spanX - fit.spanX) <= SAME_FIT_PX && Math.abs(back.spanY - fit.spanY) <= SAME_FIT_PX
    && Math.hypot(back.centreX - fit.centreX, back.centreY - fit.centreY) <= SAME_FIT_PX;
  return same ? [] : [`the return lands on ${describeOverview(back)}, not on ${describeOverview(fit)}`];
}

/**
 * No painted frame takes more than its share of the whole zoom change: the return glides, never
 * jumps. A frame longer than the run's median counts at the median pace, so a stalled frame is not a jump.
 * The Flat camera floors at the overview's zoom, so a selection the dock's close lifted to that floor
 * returns at the zoom it holds; that return is judged the same way on its pan, in canvas px.
 */
export function glideFaults(samples: readonly CameraSample[]): string[] {
  const intervals = samples.slice(1).map((s, i) => s.t - samples[i]!.t);
  const pace = [...intervals].sort((a, b) => a - b)[Math.floor(intervals.length / 2)]!;
  const first = samples[0]!;
  const last = samples.at(-1)!;
  const zoomWhole = Math.abs(Math.log(last.zoom / first.zoom));
  const zoomed = zoomWhole > ZOOM_UNCHANGED_LOG;
  const whole = zoomed ? zoomWhole : Math.hypot(last.x - first.x, last.y - first.y) * last.zoom;
  if (!zoomed && whole <= SAME_FIT_PX) return [`the camera never moved: a pan of ${whole.toFixed(2)} px`];
  const steps = samples.slice(1).map((s, i) => {
    const step = zoomed ? Math.abs(Math.log(s.zoom / samples[i]!.zoom)) : Math.hypot(s.x - samples[i]!.x, s.y - samples[i]!.y) * s.zoom;
    return step * Math.min(1, pace / intervals[i]!);
  });
  const largest = Math.max(0, ...steps);
  return largest / whole <= FRAME_SHARE_MAX ? [] : [`one frame takes ${(largest / whole).toFixed(3)} of the whole ${zoomed ? "zoom" : "pan"} over ${samples.length} frames`];
}

/** Under reduced motion a return changes the zoom in one step: no painted frame stands between the two. */
export function oneStepFaults(samples: readonly CameraSample[]): string[] {
  const from = samples[0]!.zoom;
  const to = samples.at(-1)!.zoom;
  if (!(Math.abs(Math.log(to / from)) > 0)) return ["the zoom never changed"];
  const between = samples.filter((s) => Math.abs(Math.log(s.zoom / from)) > 1e-6 && Math.abs(Math.log(s.zoom / to)) > 1e-6);
  return between.length === 0 ? [] : [`frames stand between zoom ${from.toFixed(4)} and ${to.toFixed(4)}: ${between.map((s) => s.zoom.toFixed(4)).join(", ")}`];
}
