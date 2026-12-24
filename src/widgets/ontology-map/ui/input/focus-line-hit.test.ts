import { describe, expect, it } from "vitest";

import type { DrawnFocusLine } from "../../flat-graph/frame";
import type { WorldEdge } from "../world/topology-world";
import { focusLineCandidates, pressesFocusLine } from "./focus-line-hit";
import { EDGE_PRESS_REACH_PX, hitTestEdges } from "./topology-edge-hit";

const edge = (sourceId: string, targetId: string, relationType: string): WorldEdge =>
  ({ sourceId, targetId, relationType, kind: relationType === "contains" ? "contains" : "depends", declaredBySlug: sourceId }) as WorldEdge;

/** A straight drawn line from (100, y) to (300, y). */
const line = (key: string, y: number, reach = 1): DrawnFocusLine => {
  const b = { x: 300, y };
  return { key, reach, path: { a: { x: 100, y }, c: { x: 200, y }, b, tip: b, angle: 0 } };
};

const EDGES = [
  edge("refund", "cancel", "contains"), edge("refund", "cancel", "depends_on"), edge("review", "refund", "depends_on"),
  edge("notice", "refund", "relates"), edge("refund", "payment", "is_a"),
];

const pressed = (lines: readonly DrawnFocusLine[], y: number) => hitTestEdges(focusLineCandidates(lines, EDGES), 200, y, EDGE_PRESS_REACH_PX);

describe("a press on a line of the chosen concept", () => {
  it("opens the relation that line draws, whichever side the concept stands on", () => {
    const lines = [line("needs:refund>cancel", 100), line("neededBy:review>refund", 200), line("relates:refund>notice", 300), line("broader:refund>payment", 400)];

    expect(pressed(lines, 100)).toBe(EDGES[1]);
    expect(pressed(lines, 203)).toBe(EDGES[2]);
    expect(pressed(lines, 300)).toBe(EDGES[3]);
    expect(pressed(lines, 400)).toBe(EDGES[4]);
    expect(pressed(lines, 150)).toBeNull();
  });

  it("counts as a press on the line, though not one relation, where a domain's line adds up several", () => {
    const lines = [line("needs:payments>orders", 100)];

    expect(focusLineCandidates(lines, EDGES)).toEqual([]);
    expect(pressesFocusLine(lines, 200, 104, EDGE_PRESS_REACH_PX)).toBe(true);
    expect(pressesFocusLine(lines, 200, 140, EDGE_PRESS_REACH_PX)).toBe(false);
  });

  it("waits for the line to be drawn", () => {
    expect(focusLineCandidates([line("needs:refund>cancel", 100, 0.2)], EDGES)).toEqual([]);
  });
});
