import type { DialModel, DialProject } from "../dial/dial-shapes";
import type { MapStatedRelation } from "@/shared/lib/open-vault/view-layout/map-model-client";
import { isProject } from "../dial/dial-model";
import { domainPartners } from "../dial/domain-partners";
import { isNeuralDependency } from "../model/dome-view/neural/neural-cells";
import { isOutwardHop, type NeuralImpact } from "../model/dome-view/neural/impact-spread";
import type { FlatGraphPaintTokens } from "./flat-graph-shapes";

/** How a lit line reads: what the focus needs, what needs it, a symmetric relation, a broader concept. */
export type GraphLineKind = "needs" | "neededBy" | "relates" | "broader";

/**
 * Bits of the frame summary's `lineKinds`: the line kinds the map draws now, resting arcs included;
 * `domains` marks lit lines that join domains rather than concepts, `indirect` a selection's impact
 * lines beyond its own, `projects` the lines from several projects to their domains.
 */
export const FLAT_LINE_BITS: Readonly<Record<GraphLineKind | "rest" | "domains" | "indirect" | "projects", number>> = { needs: 1, neededBy: 2, relates: 4, broader: 8, rest: 16, domains: 32, indirect: 64, projects: 128 };

/** One relation drawn for the focus; a taper is wide at `from` and points at `to`. */
export interface GraphLine {
  from: string;
  to: string;
  kind: GraphLineKind;
  /** `kind:from>to`, built once so a frame can report the line without allocating. */
  key: string;
  /** The relations the line stands for: 1 for a concept's own, the pair's count between domains. */
  weight: number;
  /**
   * An impact line's strength, 0 to 1: one "needed by" hop of a selection's impact beyond its own
   * lines, weaker the farther its dependant lies. Absent on the focus's own lines.
   */
  lift?: number;
}

/** A dependant a selection's impact reaches beyond its own lines: its fewest hops and the strength it lifts to. */
export interface LiftedConcept {
  distance: number;
  strength: number;
}

export interface GraphAttention {
  key: string;
  focusId: string | null;
  selected: boolean;
  /** Concepts drawn at full ink; null means the rest picture, where everything is. */
  lit: ReadonlySet<string> | null;
  /** The relations the focus draws, one per far concept and side. */
  lines: readonly GraphLine[];
  /** Distinct concepts the focus needs and is needed by, domains for a domain; null for the project and the rest picture. */
  reach: { needs: number; neededBy: number } | null;
  /** Concepts a lit picture names first: the focus and every line's far end. */
  named: ReadonlySet<string>;
  /** Concepts painted in the project's ink: the domain the focus sits in and its members. */
  tinted: ReadonlySet<string>;
  /** A selection's dependants at distance 2 or more outside the lit set, sinking less the nearer they lie; empty otherwise. */
  lifted: ReadonlyMap<string, LiftedConcept>;
  /** The impact `lifted` stands for: its focus and how many concepts lie at each distance; null without one. */
  impact: { focusId: string; countAt: readonly number[] } | null;
}

const NONE: ReadonlySet<string> = new Set();
const NOT_LIFTED: ReadonlyMap<string, LiftedConcept> = new Map();
const REST: GraphAttention = { key: "rest", focusId: null, selected: false, lit: null, lines: [], reach: null, named: NONE, tinted: NONE, lifted: NOT_LIFTED, impact: null };

function domainMembers(model: DialModel, domainId: string, into: Set<string>): void {
  const d = model.domainById.get(domainId);
  if (!d) return;
  into.add(domainId);
  for (const id of d.capabilityIds) {
    into.add(id);
    for (const capabilityElementId of model.capabilityById.get(id)?.elementIds ?? []) into.add(capabilityElementId);
  }
  for (const directElementId of d.directElementIds) into.add(directElementId);
}

/**
 * One capability's or element's own relations as lines, the rows its detail panel lists
 * (`readConceptReach`): one line per far concept per side, outgoing and incoming apart. A
 * dependency outranks `is_a` toward the same concept, and either outranks a symmetric relation.
 * O(relations).
 */
export function conceptLines(relations: readonly MapStatedRelation[], conceptId: string): GraphLine[] {
  const lines: GraphLine[] = [];
  const seen = new Set<string>();
  const add = (from: string, to: string, kind: GraphLineKind) => {
    const outgoing = from === conceptId;
    const far = outgoing ? to : from;
    const side = kind === "relates" ? "" : outgoing ? ">" : "<";
    if (seen.has(`${side}${far}`) || (kind === "relates" && (seen.has(`>${far}`) || seen.has(`<${far}`)))) return;
    seen.add(`${side}${far}`);
    lines.push({ from, to, kind, key: `${kind}:${from}>${to}`, weight: 1 });
  };
  for (const r of relations) {
    if (r.kind !== "depends") continue;
    if (r.from === conceptId) add(r.from, r.to, "needs");
    else if (r.to === conceptId) add(r.from, r.to, "neededBy");
  }
  for (const r of relations) {
    if (r.kind === "broader" && (r.from === conceptId || r.to === conceptId)) add(r.from, r.to, "broader");
  }
  for (const r of relations) {
    if (r.kind !== "relates") continue;
    if (r.from === conceptId) add(r.from, r.to, "relates");
    else if (r.to === conceptId) add(r.to, r.from, "relates");
  }
  return lines;
}

/** The panel's two directed totals: distinct concepts the focus needs and that need it; relates and broader lines are drawn, never counted. */
export function reachCounts(lines: readonly GraphLine[], focusId: string): { needs: number; neededBy: number } {
  let needs = 0;
  let neededBy = 0;
  for (const line of lines) {
    if (line.kind === "relates" || line.kind === "broader") continue;
    if (line.from === focusId) needs += 1;
    else neededBy += 1;
  }
  return { needs, neededBy };
}

function lightFarEnds(lines: readonly GraphLine[], focusId: string, into: Set<string>, named: Set<string>): void {
  for (const line of lines) {
    const far = line.from === focusId ? line.to : line.from;
    into.add(far);
    named.add(far);
  }
}

function capabilityReach(model: DialModel, capabilityId: string, into: Set<string>, named: Set<string>): GraphLine[] {
  const cap = model.capabilityById.get(capabilityId);
  if (!cap) return [];
  into.add(capabilityId);
  into.add(cap.domainId);
  for (const capabilityElementId of cap.elementIds) into.add(capabilityElementId);
  const lines = conceptLines(model.conceptRelations ?? [], capabilityId);
  lightFarEnds(lines, capabilityId, into, named);
  return lines;
}

/** An element, or a concept outside every domain, lights its own lines and the capability and domain it sits in. */
function ownReach(model: DialModel, elementId: string, into: Set<string>, named: Set<string>): GraphLine[] {
  into.add(elementId);
  const owner = model.capabilityOf.get(elementId);
  if (owner) {
    into.add(owner);
    named.add(owner);
  }
  const domain = model.domainOf.get(elementId);
  if (domain) into.add(domain);
  const lines = conceptLines(model.conceptRelations ?? [], elementId);
  lightFarEnds(lines, elementId, into, named);
  return lines;
}

/**
 * A domain's reach at domain level, the partners its detail panel lists (`domainPartners`): one
 * line per partner domain and direction, weighted by the relations between them. O(flows).
 */
function domainLines(model: DialModel, domainId: string): GraphLine[] {
  const { needs, usedBy } = domainPartners(model.flows, domainId);
  const lines: GraphLine[] = [];
  for (const p of needs) lines.push({ from: domainId, to: p.domainId, kind: "needs", key: `needs:${domainId}>${p.domainId}`, weight: p.links });
  for (const p of usedBy) lines.push({ from: p.domainId, to: domainId, kind: "neededBy", key: `neededBy:${p.domainId}>${domainId}`, weight: p.links });
  return lines;
}

function domainReach(model: DialModel, domainId: string, into: Set<string>, named: Set<string>): GraphLine[] {
  domainMembers(model, domainId, into);
  const lines = domainLines(model, domainId);
  lightFarEnds(lines, domainId, into, named);
  return lines;
}

/** One of several projects lights itself, the domains it holds or lists and their members; selected, its own members take its ink. */
function projectAttention(model: DialModel, project: DialProject, key: string, selected: boolean): GraphAttention {
  const lit = new Set([project.id]);
  const tinted = new Set<string>();
  for (const id of project.domainIds) domainMembers(model, id, tinted);
  for (const id of tinted) lit.add(id);
  for (const id of project.listedIds) domainMembers(model, id, lit);
  return { ...REST, key, focusId: project.id, selected, lit, named: new Set([project.id, ...project.domainIds, ...project.listedIds]), tinted: selected ? tinted : NONE };
}

/**
 * The lit set: a domain lights itself, its members and every domain it needs or is needed by, a
 * capability its domain, elements and every concept it needs, is needed by, relates to or sits
 * under, an element itself, its capability, its domain and the far end of each of its own lines.
 * The project sinks with the rest; pointing at a folder's only project lights nothing and brings back its spokes.
 * O(relations) per call; the frame caches by key.
 */
export function resolveGraphAttention(model: DialModel, focusId: string | null, selected: boolean): GraphAttention {
  if (focusId === null) return REST;
  const key = `${focusId}|${selected ? 1 : 0}`;
  if (model.projects.length > 1) {
    const project = model.projects.find(({ id }) => id === focusId);
    if (project) return projectAttention(model, project, key, selected);
  } else if (focusId === model.projectId) return { ...REST, key, focusId, selected };
  const lit = new Set<string>();
  const named = new Set<string>([focusId]);
  const lines = model.domainById.has(focusId)
    ? domainReach(model, focusId, lit, named)
    : model.capabilityById.has(focusId)
      ? capabilityReach(model, focusId, lit, named)
      : ownReach(model, focusId, lit, named);
  const reach = model.domainOf.has(focusId) ? reachCounts(lines, focusId) : null;
  const tinted = new Set<string>();
  const home = model.domainOf.get(focusId);
  if (home !== undefined && home !== null) domainMembers(model, home, tinted);
  return { key, focusId, selected, lit, lines, reach, named, tinted, lifted: NOT_LIFTED, impact: null };
}

const attentionCache = new WeakMap<DialModel, Map<string, GraphAttention>>();
const ATTENTION_CACHE_MAX = 64;

export function cachedGraphAttention(model: DialModel, focusId: string | null, selected: boolean): GraphAttention {
  let cache = attentionCache.get(model);
  if (!cache) {
    cache = new Map();
    attentionCache.set(model, cache);
  }
  const key = `${focusId ?? ""}|${selected ? 1 : 0}`;
  let hit = cache.get(key);
  if (!hit) {
    if (cache.size >= ATTENTION_CACHE_MAX) cache.clear();
    hit = resolveGraphAttention(model, focusId, selected);
    cache.set(key, hit);
  }
  return hit;
}

const unlinedCache = new WeakMap<GraphAttention, GraphAttention>();

/** The same attention drawing no relation of its own, under a key of its own so the clock and the names tell the two apart. */
export function attentionWithoutLines(attention: GraphAttention): GraphAttention {
  if (attention.lines.length === 0) return attention;
  let unlined = unlinedCache.get(attention);
  if (!unlined) unlinedCache.set(attention, (unlined = { ...attention, key: `${attention.key}|unlined`, lines: [] }));
  return unlined;
}

/**
 * Ink of one concept under an attention: `rest` with nothing lit, full when lit, `sink` otherwise; a
 * lifted dependant sits its strength of the way from `sink` to full.
 */
export function inkUnder(attention: GraphAttention, id: string, sink: number, rest = 1): number {
  if (attention.lit === null) return rest;
  if (attention.lit.has(id)) return 1;
  const lift = attention.lifted.size === 0 ? undefined : attention.lifted.get(id);
  return lift === undefined ? sink : sink + (1 - sink) * lift.strength;
}

export type ImpactStrengths = Pick<FlatGraphPaintTokens, "impactNear" | "impactMid" | "impactFar">;

/** A dependant's strength by its distance from the selection: `impactNear` at 2, `impactMid` at 3, `impactFar` beyond. */
export function impactStrength(strengths: ImpactStrengths, distance: number): number {
  return distance <= 2 ? strengths.impactNear : distance === 3 ? strengths.impactMid : strengths.impactFar;
}

/** A concept the map draws as a disc or dot of its own: not the project and not a domain. */
function isConcept(model: DialModel, id: string): boolean {
  return !isProject(model, id) && model.domainOf.has(id) && !model.domainById.has(id);
}

type ImpactEdge = Parameters<typeof isNeuralDependency>[0];
const walkedCache = new WeakMap<readonly ImpactEdge[], ReadonlySet<string>>();

/**
 * The relations a selection's impact walks, as `source>target` keys: the `depends_on` edges
 * the impact follows (`isNeuralDependency`), so a hop line is only ever a relation MCP `impact`
 * reports. Built once per edge list. O(edges).
 */
export function impactWalkedRelations(edges: readonly ImpactEdge[]): ReadonlySet<string> {
  let walked = walkedCache.get(edges);
  if (!walked) {
    const keys = new Set<string>();
    for (const edge of edges) if (isNeuralDependency(edge)) keys.add(`${edge.sourceId}>${edge.targetId}`);
    walkedCache.set(edges, (walked = keys));
  }
  return walked;
}

/**
 * A capability, element or orphan selection with its impact: every dependant at distance 2 or more
 * outside the lit set lifts at its distance's strength, and every relation the impact walked
 * (`walked`, from `impactWalkedRelations`) that crosses one hop outward beyond the selection's own
 * lines (`isOutwardHop`, a target at distance 1 or more) draws as a "needed by" line at its
 * dependant's strength; any other directional relation between those concepts draws none. The lit set, the focus's own lines, the
 * reach and the names are the selection's own, so the camera frames what it framed before. Any
 * other attention, or an impact of another focus, comes back unchanged. O(relations + impact).
 */
export function attentionWithImpact(model: DialModel, base: GraphAttention, impact: NeuralImpact, strengths: ImpactStrengths, walked: ReadonlySet<string>): GraphAttention {
  const focusId = base.focusId;
  if (base.lit === null || !base.selected || focusId === null || impact.focusId !== focusId || impact.hops < 2 || !isConcept(model, focusId)) return base;
  const lifted = new Map<string, LiftedConcept>();
  for (const [id, distance] of impact.distance) {
    if (distance < 2 || base.lit.has(id) || !isConcept(model, id)) continue;
    lifted.set(id, { distance, strength: impactStrength(strengths, distance) });
  }
  const lines = base.lines.slice();
  const seen = new Set<string>();
  for (const r of model.conceptRelations ?? []) {
    if (r.kind !== "depends") continue;
    const targetHop = r.to === focusId ? 0 : impact.distance.get(r.to) ?? -1;
    const sourceHop = impact.distance.get(r.from) ?? -1;
    if (targetHop < 1 || !isOutwardHop(targetHop, sourceHop) || !isConcept(model, r.from) || !isConcept(model, r.to)) continue;
    if (!walked.has(`${r.from}>${r.to}`)) continue;
    const key = `indirect:${r.from}>${r.to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push({ from: r.from, to: r.to, kind: "neededBy", key, weight: 1, lift: impactStrength(strengths, sourceHop) });
  }
  // Keyed by what it lights, so a rebuilt impact that lights the same concepts does not replay.
  const liftedKey = [...lifted].map(([id, { distance }]) => `${id}@${distance}`).sort().join(",");
  const linesKey = [...seen].sort().join(",");
  return { ...base, key: `${base.key}|impact:${liftedKey}|${linesKey}`, lines, lifted, impact: { focusId, countAt: impact.countAt } };
}

const impactCache = new WeakMap<NeuralImpact, { model: DialModel; base: GraphAttention; strengths: ImpactStrengths; walked: ReadonlySet<string>; attention: GraphAttention }>();

/** `attentionWithImpact`, built once per impact while its model, base attention, strengths and walked relations stand. */
export function cachedAttentionWithImpact(model: DialModel, base: GraphAttention, impact: NeuralImpact, strengths: ImpactStrengths, walked: ReadonlySet<string>): GraphAttention {
  const hit = impactCache.get(impact);
  if (hit && hit.model === model && hit.base === base && hit.walked === walked && hit.strengths.impactNear === strengths.impactNear && hit.strengths.impactMid === strengths.impactMid && hit.strengths.impactFar === strengths.impactFar) return hit.attention;
  const attention = attentionWithImpact(model, base, impact, strengths, walked);
  impactCache.set(impact, { model, base, strengths: { impactNear: strengths.impactNear, impactMid: strengths.impactMid, impactFar: strengths.impactFar }, walked, attention });
  return attention;
}
