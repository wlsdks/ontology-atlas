import { describe, expect, it } from "vitest";

import type { FlatLayoutRequest, FlatLayoutSource } from "@/shared/lib/open-vault/flat-layout-client";
import type { FlatLayoutReply } from "@/shared/lib/open-vault/flat-layout-wire";
import { flatDialInput, flatMapTokens, layoutProgramSource } from "@/tests/helpers/flat-world-inputs";
import { mapModelOf } from "@/tests/helpers/map-model";

import type { OntologyMapEdge, OntologyMapNode } from "../ui/OntologyMap";
import { runStepsSliced } from "../ui/world/lifecycle/run-steps-sliced";
import { buildTopologyWorldSteps, type TopologyWorld } from "../ui/world/topology-world";
import { createRunningLayouts, type LayoutPicture, type RunningLayouts } from "./running-layout";
import { claimFlatGraphFolder } from "./scene";

const node = (id: string, kind: OntologyMapNode["kind"]): OntologyMapNode =>
  ({ id, kind, label: id, size: 0, x: 0, y: 0, isHub: false, ownerKey: null, recentlyUpdated: false, fullDegree: 0, descendantCount: 0 }) as OntologyMapNode;
const contains = (source: string, target: string): OntologyMapEdge =>
  ({ id: `${source}>${target}`, source, target, relationType: "contains", relationQuality: null, evidenceCount: 0, kind: "contains" }) as OntologyMapEdge;

/** Three domains of four capabilities; `extra` is the capability a save added to the first. */
function folder(extra: boolean) {
  const nodes = [node("p", "project")];
  const edges: OntologyMapEdge[] = [];
  for (const domain of ["a", "b", "c"]) {
    nodes.push(node(domain, "domain"));
    edges.push(contains("p", domain));
    for (let k = 0; k < (extra && domain === "a" ? 5 : 4); k += 1) {
      nodes.push(node(`${domain}${k}`, "capability"));
      edges.push(contains(domain, `${domain}${k}`));
    }
  }
  return { nodes, edges };
}

const PICTURE: LayoutPicture = { folder: "f", area: { width: 1600, height: 900 }, labels: null, structure: "disc", attempt: 0 };

/** A map whose layouts are answered when the test says so, by the app's own Rust code. */
function map(folderName: string) {
  claimFlatGraphFolder(folderName);
  const layouts: RunningLayouts = createRunningLayouts();
  const asked: { request: FlatLayoutRequest; answer: (crowded?: string[]) => Promise<FlatLayoutReply>; refuse: () => void }[] = [];
  const source: FlatLayoutSource = (request) => {
    const { promise, resolve, reject } = Promise.withResolvers<FlatLayoutReply>();
    asked.push({
      request,
      answer: async (crowded) => {
        const settled = await layoutProgramSource(request);
        const reply = crowded ? { ...settled, crowded } : settled;
        resolve(reply);
        return reply;
      },
      refuse: () => reject("cancelled"),
    });
    return promise;
  };
  const build = (graph: ReturnType<typeof folder>, picture = PICTURE) => {
    const input = { ...flatDialInput(), runningLayout: layouts.of(picture) };
    // Made before the build starts and with no slice limit, so the first slice reaches the layout on a busy machine too.
    const model = mapModelOf(graph.nodes, graph.edges);
    const { promise, resolve, reject } = Promise.withResolvers<TopologyWorld>();
    const cancel = runStepsSliced(buildTopologyWorldSteps(graph.nodes, graph.edges, flatMapTokens, "disc", input, null, source, () => model), resolve, reject, { budgetMs: Infinity });
    return { world: promise, cancel };
  };
  return { asked, build, layouts };
}

describe("a save while the map is being laid out", () => {
  it("lets the running layout finish, then lays out the newest graph once from its positions", async () => {
    const { asked, build } = map("running-layout-save");
    const first = build(folder(false));
    expect(asked).toHaveLength(1);

    first.cancel();
    const overtaken = build(folder(false));
    overtaken.cancel();
    const newest = build(folder(true));
    expect(asked, "a save restarts nothing while the layout runs").toHaveLength(1);

    const reply = await asked[0]!.answer();
    await expect.poll(() => asked.length, { message: "the newest graph asks once, the overtaken one never" }).toBe(2);
    const { pins } = asked[1]!.request;
    const shown = ["a", "a0", "a3", "b", "b0", "c", "c3"];
    for (const id of shown) expect(pins?.positions.get(id), id).toEqual(reply.positions.get(id));
    expect(pins?.positions.has("a4"), "only the saved concept looks for a place").toBe(false);

    await asked[1]!.answer();
    const world = await newest.world;
    expect(world.nodeById.has("a4")).toBe(true);
    for (const id of shown) expect({ x: world.nodeById.get(id)!.x, y: world.nodeById.get(id)!.y }, id).toEqual(reply.positions.get(id));
  });

  it("hands on the domains an overtaken layout found no free place in, once and to its own folder", async () => {
    const { asked, build, layouts } = map("running-layout-crowded");
    build(folder(false)).cancel();
    const newest = build(folder(true));
    await asked[0]!.answer(["a"]);
    await expect.poll(() => asked.length).toBe(2);
    await asked[1]!.answer([]);
    await newest.world;
    expect(layouts.drawn(), "the map drawn stands on places that crowd it").toEqual(["a"]);
    expect(layouts.drawn()).toEqual([]);

    build(folder(false)).cancel();
    build(folder(true)).cancel();
    await asked[2]!.answer(["a"]);
    await Promise.resolve();
    build(folder(true), { ...PICTURE, folder: "another" }).cancel();
    expect(layouts.drawn(), "another folder's map hears nothing of it").toEqual([]);
  });

  it("gives the running layout's answer to a build that changed nothing a layout reads", async () => {
    const { asked, build } = map("running-layout-renamed");
    const { nodes, edges } = folder(false);
    build({ nodes, edges }).cancel();
    const renamed = build({ nodes: nodes.map((n) => (n.id === "a0" ? { ...n, label: "Refunds" } : n)), edges });
    const reply = await asked[0]!.answer();
    const world = await renamed.world;
    expect(world.dial!.model.capabilityById.get("a0")!.label).toBe("Refunds");
    expect({ x: world.nodeById.get("a0")!.x, y: world.nodeById.get("a0")!.y }).toEqual(reply.positions.get("a0"));
    expect(asked, "one layout for both").toHaveLength(1);
  });

  it("asks at once for another area, and for another folder", async () => {
    const { asked, build } = map("running-layout-area");
    build(folder(false)).cancel();
    build(folder(true), { ...PICTURE, area: { width: 900, height: 900 } }).cancel();
    expect(asked).toHaveLength(2);
    build(folder(true), { ...PICTURE, folder: "another" }).cancel();
    expect(asked).toHaveLength(3);
  });

  it("asks for the saved graph after a layout that gave no picture, and after one that is drawn", async () => {
    const { asked, build, layouts } = map("running-layout-refused");
    build(folder(false)).cancel();
    build(folder(true));
    asked[0]!.refuse();
    await expect.poll(() => asked.length).toBe(2);
    expect(asked[1]!.request.pins).toBeNull();

    layouts.drawn();
    build(folder(false)).cancel();
    expect(asked).toHaveLength(3);
  });
});
