import { describe, expect, it, vi } from "vitest";

import { codedFailure } from "@/shared/lib/failures/failure-code";
import { flatDialInput, flatMapTokens } from "@/tests/helpers/flat-world-inputs";
import { radialLayoutOf } from "@/tests/helpers/radial-layouts";

import type { RadialLayoutSource } from "../../../model/layout/layout";
import type { OntologyMapEdge, OntologyMapNode } from "../../OntologyMap";
import { applyWorldPatch, carryNames, planWorldPatch } from "../assembly/patch-world";
import { buildTopologyWorld } from "../drained-world.fixture";
import { runStepsSliced } from "../lifecycle/run-steps-sliced";
import type { TopologyWorld } from "../topology-world";
import { branchDrawing, keptBranchModels, withOpenBranch, type BranchDrawing, type BranchLook } from "./branch-model";

const node = (id: string, kind: OntologyMapNode["kind"]): OntologyMapNode =>
  ({ id, kind, label: id, size: 0, x: 0, y: 0, isHub: false, ownerKey: null, recentlyUpdated: false, fullDegree: 0, descendantCount: 0 });
const edge = (source: string, target: string, relationType = "contains"): OntologyMapEdge =>
  ({ source, target, relationType, relationQuality: null, evidenceCount: 0, kind: relationType === "contains" ? "contains" : "depends", declaredBySlug: null });

const NODES = [node("p", "project"), node("a", "domain"), node("b", "domain"), node("a1", "capability"), node("a2", "capability"), node("b1", "capability"), node("e", "element")];
const EDGES = [edge("p", "a"), edge("p", "b"), edge("a", "a1"), edge("a", "a2"), edge("b", "b1"), edge("a1", "e"), edge("a1", "a2", "depends_on"), edge("a1", "b1", "depends_on")];
const worldOf = () => buildTopologyWorld(NODES, EDGES, flatMapTokens, "disc", flatDialInput());
const later: RadialLayoutSource = (...asked) => Promise.resolve(radialLayoutOf(...asked));
const FLAT: BranchLook = {
  flat: true,
  dial: { pitch: 34, orphanPitch: 0.5, spiralC: 0.61, spiralK0: 4.5 },
  map: { ...flatMapTokens, realmFillRadius1: 130, realmFillRadius2: 190, realmFillRadius3: 250 },
};
const RINGS: BranchLook = { ...FLAT, flat: false };

/** What `branchDrawing` says once its answer is here. */
async function settled(world: TopologyWorld, rootId: string, source: RadialLayoutSource, look = FLAT): Promise<BranchDrawing> {
  const asked = branchDrawing(world, rootId, look, source);
  if ("answer" in asked) await asked.answer;
  return (branchDrawing(world, rootId, look, source) as { drawing: BranchDrawing }).drawing;
}

describe("branchDrawing", () => {
  it("is Rust's dial and model of what the branch holds, its inner relations and no other, asked once", async () => {
    const world = worldOf();
    const source = vi.fn(later);
    const drawing = await settled(world, "a", source);
    const { model, scene } = drawing.dial!;
    expect(model.domains.map((domain) => domain.id)).toEqual(["a"]);
    expect([...model.domainOf.keys()].toSorted()).toEqual(["a", "a1", "a2", "e"]);
    expect(model.capabilityDependencies.map(({ from, to }) => `${from}>${to}`)).toEqual(["a1>a2"]);
    expect([...drawing.places.keys()].toSorted()).toEqual(["a", "a1", "a2", "e"]);
    expect(scene.clusters.map((cluster) => [cluster.domainId, cluster.items.map((item) => item.id)])).toEqual([["a", ["a1", "a2"]]]);
    expect(branchDrawing(world, "a", FLAT, source)).toEqual({ drawing });
    expect(source).toHaveBeenCalledTimes(1);
  });

  it("asks nothing for a branch without a domain, which is drawn as a tree", () => {
    const source = vi.fn(later);
    expect(branchDrawing(worldOf(), "a1", FLAT, source)).toMatchObject({ drawing: { dial: null, places: new Map([["a1", { x: 0, y: 0 }], ["e", { x: 340, y: 0 }]]) } });
    expect(source).not.toHaveBeenCalled();
  });

  it("draws a branch as a tree when Rust gives no layout of it, flat or not", async () => {
    for (const look of [FLAT, RINGS]) {
      const drawing = await settled(worldOf(), "a", () => Promise.reject("layout-failed"), look);
      expect(drawing.dial).toBeNull();
      expect(drawing.places.get("a1")).toEqual({ x: 340, y: -34 });
    }
  });

  it("stands a branch on rings by depth for Neural: one or two below it lie level, more begin at the top", async () => {
    const world = worldOf();
    const two = (await settled(world, "a", later, RINGS)).places;
    expect(two.get("a")).toEqual({ x: 0, y: 0 });
    expect([two.get("a1")!.x < 0, two.get("a2")!.x > 0]).toEqual([true, true]);
    for (const id of ["a1", "a2"]) expect(two.get(id)!.y).toBeCloseTo(0, 9);

    const wide = buildTopologyWorld([node("c", "capability"), ...["x", "y", "z"].map((id) => node(id, "element"))], ["x", "y", "z"].map((id) => edge("c", id)), flatMapTokens);
    const first = (await settled(wide, "c", later, RINGS)).places.get("x")!;
    expect(first.x).toBeCloseTo(0, 9);
    expect(first.y).toBeCloseTo(-130, 9);
  });

  it("keeps what each look is drawn from, so a switch there and back asks once each", async () => {
    const world = worldOf();
    const source = vi.fn(later);
    for (const look of [FLAT, RINGS, FLAT, RINGS]) await settled(world, "a", source, look);
    expect(source).toHaveBeenCalledTimes(2);
  });

  const outdated: RadialLayoutSource = () => Promise.reject(codedFailure("outdated"));

  it("asks again once the drawn world took a save's marks, and not before", async () => {
    const world = worldOf();
    const source = vi.fn(later).mockImplementationOnce(outdated);
    const asked = branchDrawing(world, "a", FLAT, source) as { answer: Promise<string>; changed: Promise<void> };
    expect(await asked.answer).toBe("outdated");
    expect(branchDrawing(world, "a", FLAT, source), "the same lists would be refused again").toBe(asked);

    const drawn = { nodes: NODES, edges: EDGES };
    const next = { nodes: NODES.map((was) => (was.id === "a1" ? { ...was, recentlyUpdated: true } : was)), edges: EDGES };
    applyWorldPatch(world, next, planWorldPatch(world, drawn, next)!);
    await asked.changed;
    expect((await settled(world, "a", source)).dial!.model.domains.map((domain) => domain.id)).toEqual(["a"]);
    expect(source.mock.calls.map(([graph]) => graph.nodes)).toEqual([NODES, next.nodes]);
  });

  it("ends a build whose open branch the folder moved past, as an outdated layout does", async () => {
    const steps = (source: RadialLayoutSource) => {
      const { promise, resolve, reject } = Promise.withResolvers<TopologyWorld>();
      const next = worldOf();
      runStepsSliced(withOpenBranch(function* () { return next; }(), () => ({ rootId: "a", look: FLAT }), source), resolve, reject);
      return promise.then((world) => ({ world, next }));
    };
    await expect(steps(outdated)).rejects.toMatchObject({ code: "outdated" });
    const { world, next } = await steps(later);
    expect(world).toBe(next);
    expect(branchDrawing(next, "a", FLAT, later)).toMatchObject({ drawing: { dial: { model: { projectId: null } } } });
  });

  it("takes the names the drawn world takes", async () => {
    const world = worldOf();
    const { model } = (await settled(world, "a", later)).dial!;
    expect(keptBranchModels(world)).toEqual([model]);
    carryNames(world, null, NODES, NODES.map((was) => (was.id === "a2" ? { ...was, label: "Refund" } : was)));
    expect(model.capabilityById.get("a2")?.label).toBe("Refund");
  });
});
