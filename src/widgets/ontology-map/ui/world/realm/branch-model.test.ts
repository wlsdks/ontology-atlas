import { describe, expect, it, vi } from "vitest";

import { codedFailure } from "@/shared/lib/failures/failure-code";
import { flatDialInput, flatMapTokens } from "@/tests/helpers/flat-world-inputs";
import { mapModelOf } from "@/tests/helpers/map-model";

import type { DialModel } from "../../../dial/dial-shapes";
import type { MapModelSource } from "../../../model/map-model";
import type { OntologyMapEdge, OntologyMapNode } from "../../OntologyMap";
import { applyWorldPatch, carryNames, planWorldPatch } from "../assembly/patch-world";
import { buildTopologyWorld } from "../drained-world.fixture";
import { runStepsSliced } from "../lifecycle/run-steps-sliced";
import type { TopologyWorld } from "../topology-world";
import { branchModel, keptBranchModels, withOpenBranch } from "./branch-model";

const node = (id: string, kind: OntologyMapNode["kind"]): OntologyMapNode =>
  ({ id, kind, label: id, size: 0, x: 0, y: 0, isHub: false, ownerKey: null, recentlyUpdated: false, fullDegree: 0, descendantCount: 0 });
const edge = (source: string, target: string, relationType = "contains"): OntologyMapEdge =>
  ({ source, target, relationType, relationQuality: null, evidenceCount: 0, kind: relationType === "contains" ? "contains" : "depends", declaredBySlug: null });

const NODES = [node("p", "project"), node("a", "domain"), node("b", "domain"), node("a1", "capability"), node("a2", "capability"), node("b1", "capability"), node("e", "element")];
const EDGES = [edge("p", "a"), edge("p", "b"), edge("a", "a1"), edge("a", "a2"), edge("b", "b1"), edge("a1", "e"), edge("a1", "a2", "depends_on"), edge("a1", "b1", "depends_on")];
const worldOf = () => buildTopologyWorld(NODES, EDGES, flatMapTokens, "disc", flatDialInput(null));
const later: MapModelSource = (...asked) => Promise.resolve(mapModelOf(...asked));

/** What `branchModel` says once its answer is here. */
async function settled(world: TopologyWorld, rootId: string, source: MapModelSource): Promise<DialModel | null> {
  const asked = branchModel(world, rootId, source);
  if ("answer" in asked) await asked.answer;
  return (branchModel(world, rootId, source) as { model: DialModel | null }).model;
}

describe("branchModel", () => {
  it("is Rust's model of what the branch holds, its inner relations and no other, asked once", async () => {
    const world = worldOf();
    const source = vi.fn(later);
    const model = (await settled(world, "a", source))!;
    expect(model.domains.map((domain) => domain.id)).toEqual(["a"]);
    expect([...model.domainOf.keys()].toSorted()).toEqual(["a", "a1", "a2", "e"]);
    expect(model.capabilityDependencies.map(({ from, to }) => `${from}>${to}`)).toEqual(["a1>a2"]);
    expect(branchModel(world, "a", source)).toEqual({ model });
    expect(source).toHaveBeenCalledTimes(1);
  });

  it("asks nothing for a branch without a domain, which is drawn as a tree", () => {
    const source = vi.fn(later);
    expect(branchModel(worldOf(), "a1", source)).toEqual({ model: null });
    expect(source).not.toHaveBeenCalled();
  });

  it("draws a branch as a tree when Rust gives no model of it", async () => {
    expect(await settled(worldOf(), "a", () => Promise.reject("layout-failed"))).toBeNull();
  });

  const outdated: MapModelSource = () => Promise.reject(codedFailure("outdated"));

  it("asks again once the drawn world took a save's marks, and not before", async () => {
    const world = worldOf();
    const source = vi.fn(later).mockImplementationOnce(outdated);
    const asked = branchModel(world, "a", source) as { answer: Promise<string>; changed: Promise<void> };
    expect(await asked.answer).toBe("outdated");
    expect(branchModel(world, "a", source), "the same lists would be refused again").toBe(asked);

    const drawn = { nodes: NODES, edges: EDGES };
    const next = { nodes: NODES.map((was) => (was.id === "a1" ? { ...was, recentlyUpdated: true } : was)), edges: EDGES };
    applyWorldPatch(world, next, planWorldPatch(world, drawn, next)!);
    await asked.changed;
    expect((await settled(world, "a", source))!.domains.map((domain) => domain.id)).toEqual(["a"]);
    expect(source.mock.calls.map(([nodes]) => nodes)).toEqual([NODES, next.nodes]);
  });

  it("ends a build whose open branch the folder moved past, as an outdated layout does", async () => {
    const steps = (source: MapModelSource) => {
      const { promise, resolve, reject } = Promise.withResolvers<TopologyWorld>();
      const next = worldOf();
      runStepsSliced(withOpenBranch(function* () { return next; }(), () => "a", source), resolve, reject);
      return promise.then((world) => ({ world, next }));
    };
    await expect(steps(outdated)).rejects.toMatchObject({ code: "outdated" });
    const { world, next } = await steps(later);
    expect(world).toBe(next);
    expect(branchModel(next, "a", later)).toMatchObject({ model: { projectId: null } });
  });

  it("takes the names the drawn world takes", async () => {
    const world = worldOf();
    const model = (await settled(world, "a", later))!;
    expect(keptBranchModels(world)).toEqual([model]);
    carryNames(world, null, NODES, NODES.map((was) => (was.id === "a2" ? { ...was, label: "Refund" } : was)));
    expect(model.capabilityById.get("a2")?.label).toBe("Refund");
  });
});
