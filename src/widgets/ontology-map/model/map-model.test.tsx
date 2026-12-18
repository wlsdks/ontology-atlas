import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { MapConcept, MapRelation } from "@/shared/lib/open-vault/view-layout/map-graph";

import { askLayoutProgram } from "../../../../scripts/design/look/layout-program.mjs";
import { askRustForMapModel, useMapModel } from "./map-model";

/** Requests out, each answered by the app's own Rust code when the test says so. */
const waiting: { answer: () => Promise<void>; refuse: (code: string) => Promise<void> }[] = [];
vi.mock("@/shared/lib/open-vault/tauri-open-vault", async (load) => ({
  ...(await load<typeof import("@/shared/lib/open-vault/tauri-open-vault")>()),
  requestOpenVaultLayout: (bytes: Uint8Array) => {
    const { promise, resolve, reject } = Promise.withResolvers<Uint8Array>();
    waiting.push({
      answer: () => act(async () => resolve(await askLayoutProgram(bytes))),
      refuse: (code) => act(async () => reject(code)),
    });
    return promise;
  },
}));

const concept = (id: string): MapConcept => ({ id, label: id, kind: id.split(":")[0] as MapConcept["kind"] });
const contains = (source: string, target: string): MapRelation => ({ source, target, relationType: "contains" });
const NODES = ["project:shop", "domain:orders", "capability:cart"].map(concept);
const EDGES = [contains("project:shop", "domain:orders"), contains("domain:orders", "capability:cart")];
interface Graph { nodes: readonly MapConcept[]; edges: readonly MapRelation[] }

const reading = (graph: Graph) => renderHook(({ nodes, edges }: Graph) => useMapModel(nodes, edges), { initialProps: graph });

beforeEach(() => {
  waiting.length = 0;
});

describe("useMapModel", () => {
  it("is unknown until Rust answers, then one model for every reader of the same lists", async () => {
    const graph = { nodes: [...NODES], edges: [...EDGES] };
    const { result } = reading(graph);
    const other = reading(graph);
    expect(result.current).toBeNull();
    expect(waiting).toHaveLength(1);

    await waiting[0]!.answer();

    expect(result.current?.domainById.get("domain:orders")?.capabilityIds).toEqual(["capability:cart"]);
    expect(other.result.current).toBe(result.current);
    expect(askRustForMapModel(graph.nodes, graph.edges)).toBeInstanceOf(Promise);
    expect(waiting).toHaveLength(1);
  });

  it("keeps the last model through a save, and none of it for another folder", async () => {
    const { result, rerender } = reading({ nodes: [...NODES], edges: [...EDGES] });
    await waiting[0]!.answer();
    const first = result.current;

    const refund = concept("capability:refund");
    const saved = { nodes: [NODES[0]!, NODES[1]!, NODES[2]!, refund], edges: [...EDGES, contains("domain:orders", refund.id)] };
    rerender(saved);
    expect(result.current).toBe(first);
    await waiting[1]!.answer();
    expect([...result.current!.capabilityById.keys()]).toEqual(["capability:cart", "capability:refund"]);

    rerender({ nodes: ["project:other", "domain:other"].map(concept), edges: [] });
    expect(result.current).toBeNull();
  });

  it("asks again for lists Rust gave no model of", async () => {
    const graph = { nodes: [...NODES], edges: [...EDGES] };
    const { result, unmount } = reading(graph);
    await waiting[0]!.refuse("layout-failed");
    expect(result.current).toBeNull();
    unmount();

    const again = reading(graph);
    await waiting[1]!.answer();
    expect(again.result.current?.projectId).toBe("project:shop");
  });

  it("asks nothing about a map that draws nothing", () => {
    expect(reading({ nodes: [], edges: [] }).result.current).toBeNull();
    expect(waiting).toHaveLength(0);
  });
});
