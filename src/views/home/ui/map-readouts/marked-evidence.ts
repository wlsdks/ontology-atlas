import type { MapEvidence } from "@/features/vault-ontology";

type MarkedStates = MapEvidence["states"];

const NONE: ReadonlySet<string> = new Set();

/**
 * The states Flat and Neural draw: the code comparison, with every concept the toolbar counts as to
 * review marked, whichever reason put it there. Where nothing was compared the other concepts read as
 * unmarked, not as not compared. Returns `evidence.states` itself while there is nothing to add. O(nodes).
 */
export function markedEvidence(evidence: MapEvidence, due: ReadonlySet<string> = NONE, nodeIds: Iterable<string> = []): MarkedStates {
  let missing = false;
  for (const id of due) if (evidence.states.get(id) !== "stale") missing = true;
  if (!missing) return evidence.states;
  const states = new Map(evidence.states);
  if (evidence.availability !== "measured") for (const id of nodeIds) states.set(id, "current");
  for (const id of due) states.set(id, "stale");
  return states;
}

/** How many of the concepts to review the map draws a mark for, and whether it draws one as not compared. O(nodes). */
export function markedCounts(
  evidence: MapEvidence,
  due: ReadonlySet<string>,
  nodes: readonly { id: string; kind: string }[],
  drawsElements: boolean,
): { marked: number; uncompared: boolean } {
  let marked = 0;
  let uncompared = false;
  const compared = evidence.availability === "measured" && evidence.states.size > 0;
  for (const { id, kind } of nodes) {
    if (due.has(id)) marked += drawsElements || kind !== "element" ? 1 : 0;
    else if (compared && kind === "capability" && !evidence.states.has(id)) uncompared = true;
  }
  return { marked, uncompared };
}

/** Whether the map draws amber already, from the code comparison alone: a legend names it before the review queue says how many. O(nodes). */
export function drawsAmber(evidence: MapEvidence, nodes: readonly { id: string; kind: string }[], drawsElements: boolean): boolean {
  return nodes.some(({ id, kind }) => (drawsElements || kind !== "element") && evidence.states.get(id) === "stale");
}
