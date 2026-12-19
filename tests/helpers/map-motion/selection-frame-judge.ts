import type { Box, DialProbe } from "../../../src/widgets/ontology-map/dial/dial-shapes";
import { HUB_PICTURE } from "./busy-hubs";

/**
 * Whether a settled selection of the Flat map is framed and named clear of everything round it, read
 * from one drawn frame. Pure: `selection-frame.test.tsx` judges simulated frames with it and
 * `map-flat-graph-selection-frame.spec.ts` the frame a browser painted. Each rule answers what broke it.
 */

const CURVE_STEPS = 48;
/** Rounding of a box edge to canvas pixels. */
const EDGE_PX = 0.5;
/** Share of the free map a domain's star spans once a further zoom step would no longer fit it. */
const STAR_FILLS_SHARE = 0.95;

/** The custom properties the rules read, as numbers. */
export const FRAME_TOKENS = {
  margin: "--map-graph-frame-margin-px",
  ringGap: "--map-graph-selected-ring-gap-px",
  discGap: "--map-graph-selected-disc-gap-px",
  maxZoomRatio: "--map-camera-max-zoom-ratio",
  selectZoomMax: "--map-graph-select-zoom-max-ratio",
  apartMax: "--map-graph-domain-apart-max-px",
} as const;
export type FrameTokens = Record<keyof typeof FRAME_TOKENS, number>;

type Strip = DialProbe["strips"][number];

export const overlaps = (a: Box, b: Box) => a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;

const discBox = (d: { x: number; y: number; r: number }): Box => ({ minX: d.x - d.r, maxX: d.x + d.r, minY: d.y - d.r, maxY: d.y + d.r });
const farEndsOf = (lines: readonly Strip[]) => new Set(lines.flatMap((s) => s.flowKey.slice(s.flowKey.indexOf(":") + 1).split(">")));
const outsideBy = (r: Box, b: Box, margin: number) => b.minX < r.minX + margin - EDGE_PX || b.maxX > r.maxX - margin + EDGE_PX || b.minY < r.minY + margin - EDGE_PX || b.maxY > r.maxY - margin + EDGE_PX;

function crossesBox(s: Strip, b: Box): boolean {
  const point = (t: number) => ({ x: (1 - t) ** 2 * s.ax + 2 * (1 - t) * t * s.cx + t * t * s.bx, y: (1 - t) ** 2 * s.ay + 2 * (1 - t) * t * s.cy + t * t * s.by });
  for (let k = 0; k < CURVE_STEPS; k += 1) {
    const p = point(k / CURVE_STEPS);
    const q = point((k + 1) / CURVE_STEPS);
    let enter = 0;
    let leave = 1;
    let missed = false;
    for (const [d, q0] of [[p.x - q.x, p.x - b.minX], [q.x - p.x, b.maxX - p.x], [p.y - q.y, p.y - b.minY], [q.y - p.y, b.maxY - p.y]] as const) {
      if (d === 0) {
        if (q0 < 0) missed = true;
        continue;
      }
      const r = q0 / d;
      if (d < 0) enter = Math.max(enter, r);
      else leave = Math.min(leave, r);
    }
    if (!missed && enter <= leave) return true;
  }
  return false;
}

/** The names in `lit`, on no backing, that one of `lines` runs through. */
const crossedNames = (dial: DialProbe, lit: ReadonlySet<string>, lines: readonly Strip[]) =>
  dial.texts.filter((t) => t.id !== null && lit.has(t.id) && !t.backed).flatMap((t) => lines.filter((s) => crossesBox(s, t.box)).map((s) => `line ${s.flowKey} runs through ${t.role}:${t.id}`));

const HUB_LINES = /^(needs|neededBy|relates|broader):/;

/** The names a selected hub lights, on no backing, that one of its lines runs through. */
export function hubNamesCrossed(dial: DialProbe, id: string): string[] {
  const lines = dial.strips.filter((s) => HUB_LINES.test(s.flowKey));
  const { domainId } = dial.clusters.find((c) => c.capabilityIds.includes(id))!;
  return crossedNames(dial, new Set([domainId, ...farEndsOf(lines)]), lines);
}

/** A selected hub with its domain and five neighbours named inside the free map, clear of lines and of one another. */
export function hubFrameFaults(dial: DialProbe, id: string, zoomWhenPressed: number, tokens: FrameTokens): string[] {
  const { domainId, capabilityIds } = dial.clusters.find((c) => c.capabilityIds.includes(id))!;
  const lines = dial.strips.filter((s) => HUB_LINES.test(s.flowKey));
  const farEnds = farEndsOf(lines);
  const inDomain = new Set([id, domainId, ...[...farEnds].filter((end) => capabilityIds.includes(end))]);
  const faults = inDomain.size === HUB_PICTURE ? [] : [`${inDomain.size} concepts lit in the domain, not ${HUB_PICTURE}`];

  const named = dial.texts.filter((t) => t.id !== null && inDomain.has(t.id));
  for (const of of inDomain) if (!named.some((t) => t.id === of)) faults.push(`${of} is not named`);
  for (const t of named) if (outsideBy(dial.freeRect, t.box, tokens.margin)) faults.push(`${t.role}:${t.id} leaves the free map's margin`);
  faults.push(...hubNamesCrossed(dial, id));
  named.forEach((t, i) => named.slice(i + 1).forEach((u) => { if (u.id !== t.id && overlaps(t.box, u.box)) faults.push(`${t.role}:${t.id} on ${u.role}:${u.id}`); }));

  if (dial.zoomRatio > zoomWhenPressed * tokens.selectZoomMax + 1e-6) faults.push(`zooms in from ${zoomWhenPressed} to ${dial.zoomRatio}, past ${tokens.selectZoomMax} times`);
  if (dial.zoomRatio >= tokens.maxZoomRatio) faults.push(`the zoom ${dial.zoomRatio} stands at the top of its band`);
  const ring = dial.discs.find((d) => d.id === id)!;
  const home = dial.discs.find((d) => d.id === domainId)!;
  const gap = Math.hypot(ring.x - home.x, ring.y - home.y) - ring.r - tokens.ringGap - home.r;
  if (gap < tokens.discGap - EDGE_PX) faults.push(`the selection ring stands ${gap.toFixed(1)} px from its domain's disc`);

  const title = dial.texts.find((t) => t.role === "domain" && t.id === domainId);
  for (const t of dial.texts) if (title && t.id === id && overlaps(t.box, title.box)) faults.push(`${t.role} of the selection on its domain's name`);
  const marks = dial.texts.filter((t) => t.id !== null && ["capability", "element", "status"].includes(t.role));
  marks.forEach((t, i) => marks.slice(i + 1).forEach((u) => { if (u.id !== t.id && overlaps(t.box, u.box)) faults.push(`${t.role} "${t.text}" on ${u.role} "${u.text}"`); }));
  return faults;
}

/** A selected domain's star and every name it carries inside the free map, its members apart or the star filling it, its names off its lines. */
export function domainFrameFaults(dial: DialProbe, id: string, elementsOf: ReadonlyMap<string, readonly string[]>, tokens: FrameTokens): string[] {
  const star = new Set([id, ...dial.clusters.find((c) => c.domainId === id)!.capabilityIds]);
  const faults = ["domain", "status"].filter((role) => !dial.texts.some((t) => t.id === id && t.role === role)).map((role) => `the domain draws no ${role} row`);
  const discs = dial.discs.filter((d) => star.has(d.id));
  for (const d of discs) if (outsideBy(dial.freeRect, discBox(d), tokens.margin)) faults.push(`disc ${d.id} leaves the free map's margin`);
  for (const t of dial.texts) if (t.id !== null && star.has(t.id) && outsideBy(dial.freeRect, t.box, tokens.margin)) faults.push(`${t.role}:${t.id} leaves the free map's margin`);

  const elements = new Set([...star].flatMap((of) => elementsOf.get(of) ?? []));
  const members = discs.filter((d) => d.id !== id);
  const apart = Math.min(...members.flatMap((d, i) => members.slice(i + 1).map((e) => Math.hypot(d.x - e.x, d.y - e.y))));
  const boxes = [...discs, ...dial.glyphs.filter((g) => elements.has(g.id))].map(discBox).concat(dial.texts.filter((t) => t.id === id).map((t) => t.box));
  const span = (low: "minX" | "minY", high: "maxX" | "maxY") =>
    (Math.max(...boxes.map((b) => b[high])) - Math.min(...boxes.map((b) => b[low]))) / (dial.freeRect[high] - dial.freeRect[low] - tokens.margin * 2);
  const fills = Math.max(span("minX", "maxX"), span("minY", "maxY"));
  if (apart < tokens.apartMax - EDGE_PX && fills < STAR_FILLS_SHARE) faults.push(`the closest members stand ${apart.toFixed(1)} px apart and the star fills ${fills.toFixed(2)} of the free map`);

  const lines = dial.strips.filter((s) => /^(needs|neededBy):/.test(s.flowKey));
  const partners = farEndsOf(lines);
  if ([...partners].every((end) => end === id)) faults.push("the domain shows no partner domain");
  return [...faults, ...crossedNames(dial, new Set([...star, ...partners]), lines)];
}

/** The names drawn under something that covers the map, given as boxes of the canvas. */
export const namesUnder = (dial: DialProbe, covers: readonly { what: string; box: Box }[]): string[] =>
  dial.texts.flatMap((t) => covers.filter(({ box }) => overlaps(t.box, box)).map(({ what }) => `${t.role} "${t.text}" under ${what}`));
