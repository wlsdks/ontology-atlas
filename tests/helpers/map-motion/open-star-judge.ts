import type { DialProbe } from "../../../src/widgets/ontology-map/dial/dial-shapes";

/** Share of the free map's limiting side a selected domain's star spans. */
const STAR_FILL_SHARE = 0.6;

export interface StarMark { id: string; kind: "domain" | "capability" | "element"; x: number; y: number; r: number }

/** A selected domain's star as the frame drew it: its disc, member capabilities and their elements. */
export interface StarReading {
  domainId: string;
  zoomRatio: number;
  marks: StarMark[];
  /** The star's span over the free map's span, on the side where that share is larger. */
  fillShare: number;
  spanPx: { x: number; y: number };
  freePx: { x: number; y: number };
  nearestMembersPx: number;
  minCapabilityPx: number;
  minElementPx: number;
}

export interface OpenTokens { openFill: number; capOpenMaxPx: number; elementOpenMaxPx: number; capDiscMinPx: number; capDiscGainPx: number; capDiscMaxPx: number; elementDotPx: number; growthMax: number; domainApartMaxPx: number }

/** The `--map-graph-*` property each figure of an opened star is written in. */
export const OPEN_TOKEN_NAMES: Record<keyof OpenTokens, string> = {
  openFill: "open-fill", capOpenMaxPx: "cap-open-max-px", elementOpenMaxPx: "element-open-max-px", capDiscMinPx: "cap-disc-min-px", capDiscGainPx: "cap-disc-gain-px",
  capDiscMaxPx: "cap-disc-max-px", elementDotPx: "element-dot-px", growthMax: "growth-max", domainApartMaxPx: "domain-apart-max-px",
};

/** Each capability's or domain's own elements, from the map's containment edges. */
export function elementsByContainer(edges: readonly { kind: string; sourceId: string; targetId: string }[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const { kind, sourceId, targetId } of edges) {
    if (kind !== "contains" || !/^(capability|domain):/.test(sourceId) || !targetId.startsWith("element:") || out.get(sourceId)?.includes(targetId)) continue;
    out.set(sourceId, [...(out.get(sourceId) ?? []), targetId]);
  }
  return out;
}

export function readStar(dial: DialProbe, domainId: string, elementsOf: ReadonlyMap<string, readonly string[]>): StarReading {
  const capabilityIds = new Set(dial.clusters.find((c) => c.domainId === domainId)!.capabilityIds);
  const elementIds = new Set([domainId, ...capabilityIds].flatMap((id) => elementsOf.get(id) ?? []));
  const marks: StarMark[] = [
    ...dial.discs.filter((d) => d.id === domainId || capabilityIds.has(d.id)).map((d) => ({ id: d.id, kind: d.id === domainId ? "domain" as const : "capability" as const, x: d.x, y: d.y, r: d.r })),
    ...dial.glyphs.filter((g) => elementIds.has(g.id)).map((g) => ({ id: g.id, kind: "element" as const, x: g.x, y: g.y, r: g.r })),
  ];
  const minX = Math.min(...marks.map((m) => m.x - m.r));
  const maxX = Math.max(...marks.map((m) => m.x + m.r));
  const minY = Math.min(...marks.map((m) => m.y - m.r));
  const maxY = Math.max(...marks.map((m) => m.y + m.r));
  const free = dial.freeRect;
  const spanPx = { x: maxX - minX, y: maxY - minY };
  const freePx = { x: free.maxX - free.minX, y: free.maxY - free.minY };
  const members = marks.filter((m) => m.kind === "capability");
  const nearestMembersPx = Math.min(...members.flatMap((a, i) => members.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y))));
  return {
    domainId, zoomRatio: dial.zoomRatio, marks, spanPx, freePx, nearestMembersPx,
    fillShare: Math.max(spanPx.x / freePx.x, spanPx.y / freePx.y),
    minCapabilityPx: Math.min(...members.map((m) => m.r)),
    minElementPx: Math.min(...marks.filter((m) => m.kind === "element").map((m) => m.r)),
  };
}

/**
 * Each member's and element's least radius the opened star guarantees from where the marks are
 * drawn: `openFill` of its room, a pair split in proportion to the two open maxima, short of the
 * domain disc and of its nearest mark's largest own radius, and never past its open maximum.
 */
function openRadiusFloors(star: StarReading, elementsOf: ReadonlyMap<string, readonly string[]>, t: OpenTokens): Map<string, number> {
  const domain = star.marks.find((m) => m.kind === "domain")!;
  const grown = star.marks.filter((m) => m.kind !== "domain");
  const openMax = (m: StarMark) => (m.kind === "capability" ? t.capOpenMaxPx : t.elementOpenMaxPx);
  const ownMax = (m: StarMark) => (m.kind === "capability"
    ? Math.min(t.capDiscMaxPx, t.capDiscMinPx + t.capDiscGainPx * Math.sqrt(elementsOf.get(m.id)?.length ?? 0)) * t.growthMax
    : t.elementDotPx * t.growthMax);
  return new Map(grown.map((a) => {
    let room = Math.hypot(a.x - domain.x, a.y - domain.y) - domain.r;
    for (const b of grown) {
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (b === a || d === 0) continue;
      room = Math.min(room, (d * openMax(a)) / (openMax(a) + openMax(b)));
    }
    const nearest = grown.filter((b) => b !== a).sort((p, q) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(a.x - q.x, a.y - q.y))[0];
    if (nearest) room = Math.min(room, Math.hypot(a.x - nearest.x, a.y - nearest.y) - ownMax(nearest) / t.openFill);
    return [a.id, Math.min(openMax(a), t.openFill * Math.max(0, room)) - 0.5];
  }));
}

/** Pairs of the star's marks whose drawn discs overlap by more than a rounding half pixel. */
function overlappingMarks(star: StarReading): string[] {
  const { marks } = star;
  return marks.flatMap((a, i) => marks.slice(i + 1).filter((b) => Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r - 0.5).map((b) => `${a.id} x ${b.id}`));
}

export function describeStar(s: StarReading): string {
  return `${s.domainId}: zoom ${s.zoomRatio.toFixed(3)}, star ${Math.round(s.spanPx.x)} x ${Math.round(s.spanPx.y)} in ${Math.round(s.freePx.x)} x ${Math.round(s.freePx.y)} (${Math.round(s.fillShare * 100)} %), nearest members ${s.nearestMembersPx.toFixed(1)} px, least capability r ${s.minCapabilityPx.toFixed(2)}, least element r ${s.minElementPx.toFixed(2)}`;
}

/**
 * What an opened star at rest gets wrong. It must fill the free map, or stand its members the widest
 * apart; open every member and element into the room around it, larger than the overview drew it and
 * over no other mark; and answer a press at each one's centre. `atRest` is the same star in the
 * overview, and `answers` is the concept a press at a point picks.
 */
export function openStarFaults(star: StarReading, atRest: StarReading, elementsOf: ReadonlyMap<string, readonly string[]>, t: OpenTokens, answers: (mark: StarMark) => string | null): string[] {
  const grown = star.marks.filter((m) => m.kind !== "domain");
  const floors = openRadiusFloors(star, elementsOf, t);
  const restR = new Map(atRest.marks.map((m) => [m.id, m.r]));
  const under = grown.filter((m) => m.r < floors.get(m.id)!).map((m) => `${m.id} ${m.r.toFixed(2)} < ${floors.get(m.id)!.toFixed(2)}`);
  const unopened = grown.filter((m) => !(m.r > (restR.get(m.id) ?? 0))).map((m) => m.id);
  const overlaps = overlappingMarks(star);
  const missed = grown.filter((m) => answers(m) !== m.id).map((m) => m.id);
  return [
    ...(star.fillShare >= STAR_FILL_SHARE || star.nearestMembersPx >= t.domainApartMaxPx - 0.5 ? [] : ["the star neither fills the free map nor stands its members the widest apart"]),
    ...(under.length > 0 ? [`marks short of the room around them: ${under.join(", ")}`] : []),
    ...(unopened.length > 0 ? [`marks drawn no larger than at rest: ${unopened.join(", ")}`] : []),
    ...(overlaps.length > 0 ? [`marks over each other: ${overlaps.join(", ")}`] : []),
    ...(missed.length > 0 ? [`marks a press at their centre misses: ${missed.join(", ")}`] : []),
  ].map((fault) => `${fault} (${describeStar(star)})`);
}
