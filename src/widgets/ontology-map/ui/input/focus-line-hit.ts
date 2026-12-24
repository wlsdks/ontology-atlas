import { isDirectionalRelation } from "@/entities/knowledge-graph";

import type { DrawnFocusLine } from "../../flat-graph/frame";
import { isNeuralDependency } from "../../model/dome-view/neural/neural-cells";
import type { WorldEdge } from "../world/topology-world";
import { hitTestEdges, type EdgeHitCandidate } from "./topology-edge-hit";

/** The share of a line that must be drawn before it can be pointed at or pressed. */
const PRESSABLE_REACH = 0.5;

const pairIndexes = new WeakMap<readonly WorldEdge[], ReadonlyMap<string, readonly WorldEdge[]>>();

/** The relations between two concepts, by `source>target`, built once per edge list. O(edges). */
function edgesByPair(edges: readonly WorldEdge[]): ReadonlyMap<string, readonly WorldEdge[]> {
  const known = pairIndexes.get(edges);
  if (known) return known;
  const byPair = new Map<string, WorldEdge[]>();
  for (const edge of edges) {
    if (edge.kind !== "depends") continue;
    const pair = `${edge.sourceId}>${edge.targetId}`;
    const between = byPair.get(pair);
    if (between) between.push(edge);
    else byPair.set(pair, [edge]);
  }
  pairIndexes.set(edges, byPair);
  return byPair;
}

/** The one relation a line keyed `kind:from>to` draws; null for a domain line, which adds up several. O(1) amortized. */
function relationOfLine(lineKey: string, edges: readonly WorldEdge[]): WorldEdge | null {
  const colon = lineKey.indexOf(":");
  const kind = lineKey.slice(0, colon);
  const pair = lineKey.slice(colon + 1);
  const arrow = pair.indexOf(">");
  const between = edgesByPair(edges);
  const forward = between.get(pair) ?? [];
  if (kind === "needs" || kind === "neededBy") return forward.find(isNeuralDependency) ?? null;
  if (kind === "broader") return forward.find((edge) => !isNeuralDependency(edge) && isDirectionalRelation(edge.relationType)) ?? null;
  const backward = between.get(`${pair.slice(arrow + 1)}>${pair.slice(0, arrow)}`) ?? [];
  return [...forward, ...backward].find((edge) => !isDirectionalRelation(edge.relationType)) ?? null;
}

const candidateOn = <Edge>(line: DrawnFocusLine, edge: Edge): EdgeHitCandidate<Edge> => ({ edge, a: line.path.a, b: line.path.b, control: line.path.c });

/** The lines of the pointed or chosen concept as the last Flat frame drew them, each with the relation it draws. O(lines). */
export function focusLineCandidates(lines: readonly DrawnFocusLine[], edges: readonly WorldEdge[]): EdgeHitCandidate[] {
  return lines.flatMap((line) => {
    if (line.reach < PRESSABLE_REACH) return [];
    const edge = relationOfLine(line.key, edges);
    return edge === null ? [] : [candidateOn(line, edge)];
  });
}

/** Whether a press lands on any drawn line, one that adds up several relations included. O(lines). */
export function pressesFocusLine(lines: readonly DrawnFocusLine[], x: number, y: number, thresholdPx: number): boolean {
  return hitTestEdges(lines.map((line) => candidateOn(line, line.key)), x, y, thresholdPx) !== null;
}
