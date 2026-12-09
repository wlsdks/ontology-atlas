import { describe, expect, it } from "vitest";

import type { DrawnFocusLine } from "../../../flat-graph/frame";
import type { WorldEdge } from "../../world/topology-world";
import { focusLineCaptions, lineCaptionOf } from "./line-captions";

function edge(id: string, sourceId: string, targetId: string, relationType: string): WorldEdge {
  return { id, sourceId, targetId, relationType, declaredBySlug: null, kind: "depends", ax: 0, ay: 0, bx: 0, by: 0, controlX: 0, controlY: 0, t: 0, level: 2 };
}

function line(key: string, a: { x: number; y: number }, b: { x: number; y: number }, reach = 1): DrawnFocusLine {
  return { key, reach, path: { a, b, c: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, tip: b, angle: 0 } };
}

const EDGES = [
  edge("e1", "capability:a", "capability:b", "depends_on"),
  edge("e2", "capability:c", "capability:a", "depends_on"),
  edge("e3", "capability:a", "capability:d", "related_to"),
  edge("e4", "capability:a", "capability:d", "depends_on"),
  edge("e5", "capability:a", "capability:e", "depends_on"),
];
const CAPTIONS = new Map([["e1", "Depends on"], ["e2", "Depends on"], ["e3", "Related to"], ["e4", "Depends on"]]);

describe("captions on the Flat focus lines", () => {
  it("reads a line's caption from the captioned edge between its ends, the way that edge runs", () => {
    expect(lineCaptionOf("needs:capability:a>capability:b", EDGES, CAPTIONS)).toEqual({ from: "capability:a", to: "capability:b", label: "Depends on", directional: true, forward: true });
    expect(lineCaptionOf("neededBy:capability:c>capability:a", EDGES, CAPTIONS)).toMatchObject({ label: "Depends on", forward: true });
    expect(lineCaptionOf("relates:capability:d>capability:a", EDGES, CAPTIONS)).toMatchObject({ label: "Related to", directional: false, forward: false });
    expect(lineCaptionOf("needs:capability:a>capability:d", EDGES, CAPTIONS)).toMatchObject({ label: "Depends on", directional: true });
    expect(lineCaptionOf("needs:capability:a>capability:e", EDGES, CAPTIONS), "an edge the dock names no relation for").toBeNull();
  });

  it("captions each drawn line touching the focus at its middle, its arrow the way its edge runs", () => {
    const captionOf = (key: string) => lineCaptionOf(key, EDGES, CAPTIONS);
    const lines = [
      line("needs:capability:a>capability:b", { x: 0, y: 0 }, { x: 100, y: 0 }),
      line("neededBy:capability:c>capability:a", { x: 100, y: 100 }, { x: 0, y: 100 }),
      line("needs:capability:b>capability:c", { x: 0, y: 200 }, { x: 100, y: 200 }),
      line("needs:capability:a>capability:d", { x: 0, y: 300 }, { x: 100, y: 300 }, 0.3),
    ];
    const captions = focusLineCaptions(lines, "capability:a", captionOf);
    expect(captions.map(({ text, x, y }) => ({ text, x, y }))).toEqual([
      { text: "→ Depends on", x: 50, y: 0 },
      { text: "← Depends on", x: 50, y: 100 },
    ]);
  });
});
