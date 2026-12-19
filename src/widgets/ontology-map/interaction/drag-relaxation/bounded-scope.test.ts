import { describe, expect, it } from "vitest";

import { createBodyGraph } from "./body-graph";
import { createBoundedScope, MAX_RELAXED_BODIES } from "./bounded-scope";

const seed = (id: string) => ({ id, x: 0, y: 0 });
const name = (prefix: string, index: number) => `${prefix}${String(index).padStart(4, "0")}`;

/** `hub` ties `near` concepts, the first of which ties `far` more; `loose` concepts have no edge. */
function star(near: number, far: number, loose = 0) {
  const nears = Array.from({ length: near }, (_, index) => name("near", index));
  const fars = Array.from({ length: far }, (_, index) => name("far", index));
  const looses = Array.from({ length: loose }, (_, index) => name("loose", index));
  // Last first, so an answer by id cannot be the order asked by accident.
  const ids = ["hub", ...[...nears, ...fars, ...looses].reverse()];
  const edges = [...nears.map((id) => ({ source: "hub", target: id })), ...fars.map((id) => ({ source: id, target: nears[0] }))];
  return createBodyGraph(ids.map(seed), edges);
}

function cutAround(graph: ReturnType<typeof star>, centre: string, asked: readonly string[] = graph.ids): string[] {
  const bodies = Int32Array.from(asked, (id) => graph.bodyOf.get(id)!);
  const kept = createBoundedScope(graph).cut(bodies, bodies.length, graph.bodyOf.get(centre)!);
  return Array.from(bodies.subarray(0, kept), (body) => graph.ids[body]);
}

describe("createBoundedScope", () => {
  it("leaves a scope at the limit alone", () => {
    const graph = star(MAX_RELAXED_BODIES - 1, 0);
    expect(cutAround(graph, "hub")).toEqual(graph.ids);
  });

  it("keeps every nearer concept, then the first of the next distance by id, in the order asked", () => {
    const graph = star(300, 400);
    const kept = cutAround(graph, "hub");
    const fars = Array.from({ length: MAX_RELAXED_BODIES - 301 }, (_, index) => name("far", index));
    expect(kept).toHaveLength(MAX_RELAXED_BODIES);
    expect(kept.filter((id) => id.startsWith("far")).sort()).toEqual(fars);
    expect(kept.filter((id) => id.startsWith("near"))).toHaveLength(300);
    expect(kept).toEqual(graph.ids.filter((id) => kept.includes(id)));
  });

  it("measures distance through concepts that were not asked for", () => {
    const graph = star(300, 400);
    const asked = graph.ids.filter((id) => id !== name("near", 0));
    const kept = cutAround(graph, "hub", asked);
    expect(kept.filter((id) => id.startsWith("near"))).toHaveLength(299);
    expect(kept).toContain(name("far", 0));
  });

  it("takes concepts no path reaches last, by id", () => {
    const kept = cutAround(star(500, 0, 100), "hub");
    expect(kept.filter((id) => id.startsWith("loose")).sort()).toEqual(Array.from({ length: 11 }, (_, index) => name("loose", index)));
  });

  it("gives each cut its own answer when one scope is cut again and again", () => {
    const graph = star(300, 400);
    const scope = createBoundedScope(graph);
    const cut = (centre: string) => {
      const bodies = Int32Array.from(graph.ids, (_, body) => body);
      return Array.from(bodies.subarray(0, scope.cut(bodies, bodies.length, graph.bodyOf.get(centre)!)));
    };
    const first = cut("hub");
    const elsewhere = cut(name("far", 399));
    expect(elsewhere).not.toEqual(first);
    expect(cut("hub")).toEqual(first);
  });
});
