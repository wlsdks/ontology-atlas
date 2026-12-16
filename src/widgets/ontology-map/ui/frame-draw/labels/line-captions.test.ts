import { describe, expect, it } from "vitest";

import type { DrawnFocusLine } from "../../../flat-graph/frame";
import type { WorldEdge } from "../../world/topology-world";
import { focusLineCaptions, lineRelations } from "./line-captions";

function edge(id: string, sourceId: string, targetId: string, relationType: string): WorldEdge {
  return { id, sourceId, targetId, relationType, declaredBySlug: null, kind: "depends", ax: 0, ay: 0, bx: 0, by: 0, controlX: 0, controlY: 0, t: 0, level: 2 };
}

function line(key: string, a: { x: number; y: number }, b: { x: number; y: number }, reach = 1): DrawnFocusLine {
  return { key, reach, path: { a, b, c: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, tip: b, angle: 0 } };
}

const LABELS: Record<string, string> = { depends_on: "Depends on", is_a: "Is a", related_to: "Related to" };

/** The dock's caption map: every edge named by its type's words, as `useMapRelationCaptions` names them. */
function captionsOf(edges: readonly WorldEdge[]): Map<string, string> {
  return new Map(edges.map((e) => [e.id!, LABELS[e.relationType]!]));
}

/** The captions the focus lines draw, as `edgeId: text`. */
function captioned(edges: readonly WorldEdge[], captions: ReadonlyMap<string, string>, lines: readonly DrawnFocusLine[], focusId: string, domainOf: ReadonlyMap<string, string | null> | null = null): string[] {
  return focusLineCaptions(lines, focusId, (key) => lineRelations(key, edges, captions, domainOf)).map((c) => `${c.edgeId}: ${c.text}`).sort();
}

const RIGHT = { a: { x: 0, y: 0 }, b: { x: 100, y: 0 } };

describe("captions on the Flat focus lines", () => {
  it("names every relation one line stands for, an is_a beside the dependency it shares the line with", () => {
    const edges = [edge("isA", "capability:a", "capability:b", "is_a"), edge("dep", "capability:a", "capability:b", "depends_on")];
    expect(captioned(edges, captionsOf(edges), [line("needs:capability:a>capability:b", RIGHT.a, RIGHT.b)], "capability:a")).toEqual(["dep: → Depends on", "isA: → Is a"]);
  });

  it("names a symmetric relation recorded the other way on the dependency's line, without an arrow", () => {
    const edges = [edge("dep", "capability:a", "capability:b", "depends_on"), edge("rel", "capability:b", "capability:a", "related_to")];
    expect(captioned(edges, captionsOf(edges), [line("needs:capability:a>capability:b", RIGHT.a, RIGHT.b)], "capability:a")).toEqual(["dep: → Depends on", "rel: Related to"]);
  });

  it("captions an edge two drawn lines stand for once, on the line drawn furthest", () => {
    const edges = [edge("rel", "capability:a", "capability:b", "related_to")];
    const lines = [line("needs:capability:a>capability:b", RIGHT.a, RIGHT.b, 0.6), line("neededBy:capability:b>capability:a", { x: 0, y: 50 }, { x: 100, y: 50 }, 0.9)];
    const captions = focusLineCaptions(lines, "capability:a", (key) => lineRelations(key, edges, captionsOf(edges), null));
    expect(captions.map(({ edgeId, y }) => ({ edgeId, y }))).toEqual([{ edgeId: "rel", y: 50 }]);
  });

  it("never borrows the reverse dependency for a line whose own edge the dock does not name", () => {
    const edges = [edge("own", "capability:a", "capability:e", "depends_on"), edge("back", "capability:e", "capability:a", "depends_on")];
    const captions = new Map([["back", "Depends on"]]);
    expect(captioned(edges, captions, [line("needs:capability:a>capability:e", RIGHT.a, RIGHT.b)], "capability:a")).toEqual([]);
  });

  it("points each arrow the way its own edge runs and leaves out lines short of their middle and relations off the focus", () => {
    const edges = [edge("in", "capability:c", "capability:a", "depends_on"), edge("far", "capability:b", "capability:c", "depends_on"), edge("short", "capability:a", "capability:d", "depends_on")];
    const lines = [
      line("neededBy:capability:c>capability:a", { x: 100, y: 0 }, { x: 0, y: 0 }),
      line("needs:capability:b>capability:c", RIGHT.a, RIGHT.b),
      line("needs:capability:a>capability:d", RIGHT.a, RIGHT.b, 0.3),
    ];
    expect(captioned(edges, captionsOf(edges), lines, "capability:a")).toEqual(["in: ← Depends on"]);
  });

  it("lets a caption leave its line's middle only once the line is drawn whole", () => {
    const edges = [edge("dep", "capability:a", "capability:b", "depends_on")];
    const slides = (reach: number) =>
      focusLineCaptions([line("needs:capability:a>capability:b", RIGHT.a, RIGHT.b, reach)], "capability:a", (key) => lineRelations(key, edges, captionsOf(edges), null)).map((caption) => caption.line !== undefined);
    expect(slides(0.8)).toEqual([false]);
    expect(slides(1)).toEqual([true]);
  });

  it("captions a domain's line with the domain's own dependencies on the far domain and its concepts", () => {
    const domainOf = new Map<string, string | null>([["domain:d", "domain:d"], ["domain:e", "domain:e"], ["capability:x", "domain:e"], ["capability:m", "domain:d"]]);
    const edges = [
      edge("onDomain", "domain:d", "domain:e", "depends_on"),
      edge("onMember", "domain:d", "capability:x", "depends_on"),
      edge("isA", "domain:d", "capability:x", "is_a"),
      edge("between", "capability:m", "capability:x", "depends_on"),
    ];
    expect(captioned(edges, captionsOf(edges), [line("needs:domain:d>domain:e", RIGHT.a, RIGHT.b)], "domain:d", domainOf)).toEqual(["onDomain: → Depends on", "onMember: → Depends on"]);
  });
});
