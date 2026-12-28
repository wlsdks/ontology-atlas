import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import type { MapConcept, MapRelation } from "@/shared/lib/open-vault/view-layout/map-graph";
import { layOutFlatGraph } from "../../../../tests/helpers/flat-layout";
import { mapModelOf } from "../../../../tests/helpers/map-model";
import type { DialLabels, DialModel, Point } from "../dial/dial-shapes";
import { lineCrossings } from "./names/lit-lines";
import { linesCross } from "./names/lit-lines.fixture";
import { cachedGraphAttention } from "./attention";
import type { FittedLayout, FlatGraphFrame } from "./flat-graph-shapes";
import { bowPastHubs, type HubBlock } from "./line-bow";
import { TITLE_SIDES, domainTitleBlocks, hubBlockReachPx, hubBlocksOf, projectBlock, restingCaption } from "./names/titles";
import { capabilityDiscRadiusPx, drawnGrowth, graphDiscRadiusPx } from "./marks";
import { admittedNames } from "./names";
import { stepScale, zoomStep } from "./names/zoom-step";
import { claimFlatGraphFolder, flatGraphPins, holdMainProject, settleFlatGraph } from "./scene";
import { resolveFlatGraphTokens } from "./tokens";

const css = new Map<string, string>();
for (const file of ["app/styles/map-graph-tokens.css", "app/styles/tokens.css", "app/styles/base-map-tokens.css"]) {
  for (const m of readFileSync(join(process.cwd(), file), "utf8").matchAll(/(--[\w-]+):\s*([^;]+);/g)) if (!css.has(m[1]!)) css.set(m[1]!, m[2]!.trim());
}
const TOKENS = resolveFlatGraphTokens((v) => css.get(v) ?? "");
const LABELS: DialLabels = {
  units: (c, e) => `${c}/${e}`, stale: String, orphans: String, more: String, reading: () => "", settling: () => "", linksShown: () => "",
  reachNone: () => "No dependencies", project: () => "Project", noDomains: () => "No domains yet", noProject: () => "In no project",
};
const measure = (text: string, font: string) => text.length * (Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1]) || 12) * 0.6;
const FACE = "sans-serif";
const FOLDER = "several-projects";

/** Projects by the capabilities each of their domains holds. */
function folderOf(projects: Record<string, number[]>, more: { nodes?: MapConcept[]; edges?: MapRelation[] } = {}): DialModel {
  const nodes: MapConcept[] = [];
  const edges: MapRelation[] = [];
  for (const [project, domains] of Object.entries(projects)) {
    nodes.push({ id: project, label: project, kind: "project" });
    domains.forEach((count, d) => {
      const domain = `${project}-d${d}`;
      nodes.push({ id: domain, label: domain, kind: "domain" });
      edges.push({ source: project, target: domain, relationType: "contains" });
      for (let c = 0; c < count; c += 1) {
        nodes.push({ id: `${domain}-c${c}`, label: `c${c}`, kind: "capability" });
        edges.push({ source: domain, target: `${domain}-c${c}`, relationType: "contains" });
      }
    });
  }
  return mapModelOf([...nodes, ...(more.nodes ?? [])], [...edges, ...(more.edges ?? [])]);
}

function frameOf(model: DialModel): FlatGraphFrame {
  const input = { model, tokens: TOKENS.paint, labels: LABELS, measureText: measure, fontFamily: FACE };
  return { areaPx: { width: 1300, height: 800 }, titles: domainTitleBlocks(input), compactTitles: domainTitleBlocks(input, "name"), capDiscPx: TOKENS.paint.capDiscMaxPx, hubPx: hubBlockReachPx(input) };
}

/** One save of the open folder: the model as the map holds it, laid out from the places shown before. */
function save(model: DialModel): { model: DialModel; layout: FittedLayout } {
  const held = holdMainProject(FOLDER, model);
  const layout = layOutFlatGraph(held, TOKENS.layout, flatGraphPins(FOLDER, held, FACE), frameOf(held));
  settleFlatGraph(FOLDER, held, layout, "settled", FACE);
  return { model: held, layout };
}

const open = (model: DialModel) => {
  claimFlatGraphFolder("another");
  claimFlatGraphFolder(FOLDER);
  return save(model);
};

/** The concepts of `before` that stand elsewhere in `after`. */
const movedIn = (before: FittedLayout, after: FittedLayout, of: (id: string) => boolean = () => true) =>
  [...before.positions].filter(([id, at]) => {
    const now = after.positions.get(id);
    return of(id) && now !== undefined && Math.hypot(now.x - at.x, now.y - at.y) > 1e-6;
  }).map(([id]) => id);

describe("the fullest project of an open folder", () => {
  beforeEach(() => claimFlatGraphFolder("another"));

  it("stays the main one, and nothing moves, when two saves make the other the fuller", () => {
    // 3 domains with 38 and 39 capabilities: 41 and 42 concepts.
    const first = open(folderOf({ shop: [13, 13, 12], ops: [13, 13, 13] }));
    expect(first.model.projectId).toBe("ops");

    const tied = save(folderOf({ shop: [13, 13, 13], ops: [13, 13, 13] }));
    const passed = save(folderOf({ shop: [14, 13, 13], ops: [13, 13, 13] }));
    expect(folderOf({ shop: [14, 13, 13], ops: [13, 13, 13] }).projectId, "Rust alone would choose the other").toBe("shop");
    for (const [step, before, now] of [["tied", first, tied], ["passed", tied, passed]] as const) {
      expect(now.model.projectId, step).toBe("ops");
      expect(movedIn(before.layout, now.layout), step).toEqual([]);
    }
    expect(passed.layout.positions.has("shop-d0-c13"), "the saved concept is on the map").toBe(true);

    expect(open(folderOf({ shop: [14, 13, 13], ops: [13, 13, 13] })).model.projectId, "opened again").toBe("shop");
  });

  it("takes the first by id where two hold as many, whatever order the folder lists them in", () => {
    expect(open(folderOf({ shop: [3, 3, 3], ops: [3, 3, 3] })).model.projectId).toBe("ops");
    expect(open(folderOf({ ops: [3, 3, 3], shop: [3, 3, 3] })).model.projectId).toBe("ops");
  });

  it("keeps the lines to the domains as they rest while one save takes it past two thirds", () => {
    const at = open(folderOf({ shop: [5, 5, 4], ops: [4, 3] }));
    const past = folderOf({ shop: [5, 5, 5], ops: [4, 3] });
    expect([at.model.firstLeads, past.firstLeads]).toEqual([false, true]);
    expect(save(past).model.firstLeads).toBe(false);
    expect(open(past).model.firstLeads).toBe(true);
  });

  it("gives way to the fullest left once it leaves the folder", () => {
    open(folderOf({ shop: [9, 9, 9], ops: [4, 4, 4], desk: [2, 2, 2] }));
    const left = save(folderOf({ ops: [4, 4, 4], desk: [2, 2, 2] }));
    expect(left.model.projectId).toBe("ops");
  });
});

describe("a project that comes, goes or changes beside the others", () => {
  it("moves no concept of the first when a second is added, and none of those left when one goes", () => {
    const alone = open(folderOf({ shop: [6, 5, 4] }));
    const beside = save(folderOf({ shop: [6, 5, 4], desk: [2] }));
    expect(movedIn(alone.layout, beside.layout)).toEqual([]);
    const gone = save(folderOf({ shop: [6, 5, 4] }));
    expect(movedIn(beside.layout, gone.layout)).toEqual([]);
    const withoutMain = open(folderOf({ shop: [6, 5, 4], ops: [3, 3, 3] }));
    expect(movedIn(withoutMain.layout, save(folderOf({ ops: [3, 3, 3] })).layout), "the main one left").toEqual([]);
  });

  /** A folder whose capabilities hold elements, saved with one thing more. */
  it("moves no concept, elements with them, whatever a save adds to whichever project", () => {
    type Added = { nodes: MapConcept[]; edges: MapRelation[] };
    const sizes = { shop: [4, 4], ops: [5, 5, 2, 1, 5, 3, 2], desk: [1, 4] };
    const within = (parent: string, id: string, kind: MapConcept["kind"]): Added => ({ nodes: [{ id, label: id, kind }], edges: [{ source: parent, target: id, relationType: "contains" }] });
    const joinAll = (parts: Added[]): Added => ({ nodes: parts.flatMap((part) => part.nodes), edges: parts.flatMap((part) => part.edges) });
    const fans = joinAll(Object.entries(sizes).flatMap(([project, domains]) => domains.flatMap((count, d) =>
      [...Array(count).keys()].flatMap((c) => [0, 1, 2].map((e) => within(`${project}-d${d}-c${c}`, `${project}-d${d}-c${c}-e${e}`, "element"))))));
    const many = (count: number, parent: string, kind: MapConcept["kind"]) => joinAll([...Array(count).keys()].map((k) => within(parent, `${parent}-new${k}`, kind)));
    for (const project of Object.keys(sizes)) {
      let at = open(folderOf(sizes, fans));
      let all = fans;
      // The second domain holds more new capabilities than old ones, the case one project lays out again.
      for (const [what, added] of [
        ["a domain", within(project, `${project}-new`, "domain")],
        ["capabilities", many(7, `${project}-d1`, "capability")],
        ["an element", many(1, `${project}-d1-c0`, "element")],
        ["elements", many(9, `${project}-d0-c0`, "element")],
      ] as const) {
        all = joinAll([all, added]);
        const next = save(folderOf(sizes, all));
        expect(movedIn(at.layout, next.layout), `${what} in ${project}`).toEqual([]);
        expect(added.nodes.filter(({ id }) => !next.layout.positions.has(id)), `${what} in ${project} is drawn`).toEqual([]);
        at = next;
      }
    }
  });

  /** A folder with exactly the projects of `grounds` over the same domains, each `[its capabilities]` by its own id. */
  const written = (domains: Record<string, number>, grounds: Record<string, string[]>, listed: MapRelation[] = []): DialModel => {
    const nodes: MapConcept[] = Object.keys(grounds).map((id) => ({ id, label: id, kind: "project" }));
    const edges: MapRelation[] = [...listed];
    for (const [domain, count] of Object.entries(domains)) {
      nodes.push({ id: domain, label: domain, kind: "domain" });
      for (let c = 0; c < count; c += 1) {
        nodes.push({ id: `${domain}-c${c}`, label: `c${c}`, kind: "capability" });
        edges.push({ source: domain, target: `${domain}-c${c}`, relationType: "contains" });
      }
    }
    for (const [project, own] of Object.entries(grounds)) for (const domain of own) edges.push({ source: project, target: domain, relationType: "contains" });
    return mapModelOf(nodes, edges);
  };

  it("moves no concept when a project file is written over domains already shown, or a domain changes project", () => {
    const domains = { a: 5, b: 3, c: 4, d: 2, e: 3, f: 4 };
    const all = Object.keys(domains);
    for (const [what, before, after, listed] of [
      ["two files where there was none", {}, { shop: ["a", "b", "c"], ops: ["d", "e", "f"] }],
      ["a second file takes the domains in none", { shop: ["a", "b", "c"] }, { shop: ["a", "b", "c"], ops: ["d", "e", "f"] }],
      ["a third file takes the domains in none", { shop: ["a", "b"], ops: ["c", "d"] }, { shop: ["a", "b"], ops: ["c", "d"], desk: ["e", "f"] }],
      ["a file earlier in the folder lists another's domain", { shop: ["a", "b", "c"], ops: ["d", "e", "f"] }, { desk: ["a"], shop: ["b", "c"], ops: ["d", "e", "f"] }, [{ source: "shop", target: "a", relationType: "contains", listedOnly: true }]],
      ["a project split in two", { shop: ["a", "b", "c", "d"], ops: ["e", "f"] }, { shop: ["a", "b"], desk: ["c", "d"], ops: ["e", "f"] }],
      ["a project split into two new ones", { shop: ["a", "b", "c", "d"], ops: ["e", "f"] }, { till: ["a", "b"], desk: ["c", "d"], ops: ["e", "f"] }],
      ["a domain goes to another project", { shop: ["a", "b", "c"], ops: ["d", "e", "f"] }, { shop: ["a", "b"], ops: ["c", "d", "e", "f"] }],
    ] as [string, Record<string, string[]>, Record<string, string[]>, MapRelation[]?][]) {
      const was = open(written(domains, before));
      const now = save(written(domains, after, listed));
      expect(movedIn(was.layout, now.layout), what).toEqual([]);
      const marks = Object.keys(after).map((id) => now.layout.positions.get(id)!);
      const near = marks.flatMap((at, k) => [...marks.slice(k + 1), ...all.map((id) => now.layout.positions.get(id)!)].filter((other) => Math.hypot(other.x - at.x, other.y - at.y) < TOKENS.paint.projectDiscPx + TOKENS.paint.domainDiscPx));
      expect(near, `${what}: no mark lies on another`).toEqual([]);
    }
  });

  it("stands a new domain by its project when the project's own list is saved just after the domain's file", () => {
    const sizes = { shop: [6, 5, 4], ops: [5, 5, 2] };
    const nodes: MapConcept[] = [{ id: "gift", label: "gift", kind: "domain" }];
    const edges: MapRelation[] = [{ source: "shop", target: "gift", relationType: "contains" }];
    open(folderOf(sizes));
    const atOnce = save(folderOf(sizes, { nodes, edges })).layout.positions.get("gift")!;

    open(folderOf(sizes));
    const alone = save(folderOf(sizes, { nodes }));
    const listed = save(folderOf(sizes, { nodes, edges }));
    // The map drew once more to hold the domain far out, so its scale, and the room a title takes, differ a little.
    const beside = listed.layout.positions.get("gift")!;
    expect(Math.hypot(beside.x - atOnce.x, beside.y - atOnce.y)).toBeLessThan(TOKENS.layout.domainClearance);
    expect(movedIn(alone.layout, listed.layout, (id) => id !== "gift")).toEqual([]);

  });

  it("stands it there however many saves come before the project's list, and once", () => {
    const sizes = { shop: [6, 5, 4], ops: [5, 5, 2] };
    const grown = { shop: [6, 5, 4], ops: [5, 5, 4] };
    const nodes: MapConcept[] = [{ id: "gift", label: "gift", kind: "domain" }];
    const edges: MapRelation[] = [{ source: "shop", target: "gift", relationType: "contains" }];
    const fromShop = ({ layout }: { layout: FittedLayout }) => {
      const [shop, gift] = [layout.positions.get("shop")!, layout.positions.get("gift")!];
      return Math.hypot(gift.x - shop.x, gift.y - shop.y);
    };
    open(folderOf(sizes));
    save(folderOf(sizes, { nodes }));
    save(folderOf({ ...sizes, ops: [5, 5, 3] }, { nodes }));
    const alone = save(folderOf(grown, { nodes }));
    const listed = save(folderOf(grown, { nodes, edges }));
    expect(fromShop(listed), "by its project").toBeLessThan(fromShop(alone) / 2);
    expect(movedIn(alone.layout, listed.layout, (id) => id !== "gift"), "nothing else moves").toEqual([]);
    const after = save(folderOf({ ...grown, desk: [2] }, { nodes, edges }));
    expect(movedIn(listed.layout, after.layout), "a listed domain stays").toEqual([]);
  });

  /** Domains of `sizes` written one a save beside `beside`, in no project yet, and the map after the last. */
  const writtenFirst = (beside: Record<string, number[]>, count: number) => {
    const names = [...Array(count).keys()].map((k) => `new${k}`);
    const nodes: MapConcept[] = [];
    const edges: MapRelation[] = [];
    const first = open(folderOf(beside));
    let at = first;
    for (const name of names) {
      nodes.push({ id: name, label: name, kind: "domain" });
      for (let c = 0; c < 3; c += 1) {
        nodes.push({ id: `${name}-c${c}`, label: `c${c}`, kind: "capability" });
        edges.push({ source: name, target: `${name}-c${c}`, relationType: "contains" });
      }
      at = save(folderOf(beside, { nodes: [...nodes], edges: [...edges] }));
    }
    const listIn = (projects: Record<string, string[]>) => save(folderOf(beside, {
      nodes: [...nodes, ...Object.keys(projects).filter((id) => !(id in beside)).map((id) => ({ id, label: id, kind: "project" as const }))],
      edges: [...edges, ...Object.entries(projects).flatMap(([source, own]) => own.map((target) => ({ source, target, relationType: "contains" as const })))],
    }));
    return { names, at, listIn };
  };
  const middleOf = (layout: FittedLayout, ids: string[]) => {
    const all = ids.map((id) => layout.positions.get(id)!);
    return { x: all.reduce((sum, { x }) => sum + x, 0) / all.length, y: all.reduce((sum, { y }) => sum + y, 0) / all.length };
  };
  const reachOf = (layout: FittedLayout, ids: string[]) => Math.max(...ids.map((id) => apart(layout.positions.get(id)!, middleOf(layout, ids))));
  const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

  it("moves nothing when a project's file is written after its domains, alone or beside other projects", () => {
    // The only project of the folder, beside one whose own the domains were until then, and beside two.
    const beside: Record<string, number[]>[] = [{}, { ops: [4, 3, 3] }, { ops: [4, 3, 3], lab: [3, 3, 2] }];
    for (const others of beside) {
      const { names, at, listIn } = writtenFirst(others, 8);
      const now = listIn({ shop: names });
      const label = `beside ${Object.keys(others).join() || "none"}`;
      expect(movedIn(at.layout, now.layout), label).toEqual([]);
      const mark = now.layout.positions.get("shop")!;
      expect(apart(mark, middleOf(now.layout, names)), label).toBeLessThan(reachOf(now.layout, names));
      expect(Math.min(...[...now.layout.positions].filter(([id]) => id !== "shop").map(([, p]) => apart(mark, p))), label).toBeGreaterThan(TOKENS.paint.capDiscMaxPx * 2);
    }
  });

  it("moves only the domains of the project already there when one save lists some in it and some in a new one", () => {
    const { names, at, listIn } = writtenFirst({ ops: [4, 3, 3], lab: [3, 3, 2] }, 6);
    const old = names.slice(4);
    const now = listIn({ ops: old, shop: names.slice(0, 4) });
    const moved = movedIn(at.layout, now.layout);
    expect(moved.filter((id) => !old.some((name) => id.startsWith(name)))).toEqual([]);
    const ops = now.layout.positions.get("ops")!;
    for (const name of old) expect(apart(now.layout.positions.get(name)!, ops), name).toBeLessThan(apart(at.layout.positions.get(name)!, ops));
  });

  it("moves nothing when a new project lists the domains written before it a few at a time", () => {
    const { names, at, listIn } = writtenFirst({ ops: [4, 3, 3], lab: [3, 3, 2] }, 6);
    const some = listIn({ shop: names.slice(0, 2) });
    expect(movedIn(at.layout, some.layout), "the first two").toEqual([]);
    expect(movedIn(some.layout, listIn({ shop: names }).layout), "the rest").toEqual([]);
  });

  it("brings an empty project's mark to the domains written after it, and moves none of them", () => {
    const { names, at, listIn } = writtenFirst({ ops: [4, 3, 3], shop: [] }, 6);
    const now = listIn({ shop: names });
    expect(movedIn(at.layout, now.layout)).toEqual(["shop"]);
    expect(apart(now.layout.positions.get("shop")!, middleOf(now.layout, names))).toBeLessThan(reachOf(now.layout, names));
  });

  it("moves no domain when a project that leaves makes the last one hold them all", () => {
    const nodes: MapConcept[] = [{ id: "gift", label: "gift", kind: "domain" }];
    open(folderOf({ shop: [6, 5, 4], ops: [5, 5, 2] }));
    const seen = save(folderOf({ shop: [6, 5, 4], ops: [5, 5, 2] }, { nodes }));
    expect(movedIn(seen.layout, save(folderOf({ shop: [6, 5, 4] }, { nodes })).layout)).toEqual([]);
  });

  it("keeps a domain the folder opened with in no project where it stands when a project lists it", () => {
    const sizes = { shop: [6, 5, 4], ops: [5, 5, 2] };
    const nodes: MapConcept[] = [{ id: "gift", label: "gift", kind: "domain" }];
    const seen = open(folderOf(sizes, { nodes }));
    const claimed = save(folderOf(sizes, { nodes, edges: [{ source: "shop", target: "gift", relationType: "contains" }] }));
    expect(movedIn(seen.layout, claimed.layout)).toEqual([]);
  });

  it("puts a project, a domain and a capability back where they stood when a removal is undone", () => {
    const whole = { shop: [6, 5, 4], ops: [3, 3, 3], desk: [2, 2] };
    for (const [what, less] of [
      ["a project", { shop: [6, 5, 4], desk: [2, 2] }],
      ["the main project", { ops: [3, 3, 3], desk: [2, 2] }],
      ["all but one", { shop: [6, 5, 4] }],
      ["a domain", { shop: [6, 5], ops: [3, 3, 3], desk: [2, 2] }],
      ["capabilities", { shop: [6, 2, 4], ops: [3, 3, 3], desk: [2, 2] }],
    ] as [string, Record<string, number[]>][]) {
      const before = open(folderOf(whole));
      save(folderOf(less));
      // Another concept saved meanwhile takes nothing of it, and a second undo finds it too.
      save(folderOf(less, { nodes: [{ id: "stray", label: "stray", kind: "capability" }] }));
      const after = save(folderOf(whole));
      expect(movedIn(before.layout, after.layout), what).toEqual([]);
      save(folderOf(less));
      expect(movedIn(before.layout, save(folderOf(whole)).layout), `${what} again`).toEqual([]);
    }
  });

  it("forgets where a removed project stood once the folder is opened again", () => {
    open(folderOf({ shop: [6, 5, 4], ops: [3, 3, 3] }));
    save(folderOf({ shop: [6, 5, 4] }));
    const anew = open(folderOf({ shop: [6, 5, 4] }));
    const pins = flatGraphPins(FOLDER, folderOf({ shop: [6, 5, 4], ops: [3, 3, 3] }), FACE)!;
    expect(anew.layout.positions.has("ops")).toBe(false);
    expect([...pins.seeds.keys()]).toEqual([]);
  });

  it("keeps the places of a project whose id changes", () => {
    const before = open(folderOf({ shop: [6, 5, 4], ops: [3, 3, 3] }));
    const nodes = [...before.model.about.graph.nodes].map((node) => (node.id === "ops" ? { ...node, id: "desk" } : node));
    const edges = [...before.model.about.graph.edges].map((edge) => (edge.source === "ops" ? { ...edge, source: "desk" } : edge));
    const after = save(mapModelOf(nodes, edges));
    expect(movedIn(before.layout, after.layout)).toEqual([]);
    expect(after.layout.positions.get("desk")).toEqual(before.layout.positions.get("ops"));
  });
});

describe("a project's name and lines beside its domains", () => {
  const model = folderOf({ shop: [4, 3, 3], ops: [3, 2, 2], empty: [] }, { nodes: [{ id: "stray", label: "stray", kind: "domain" }], edges: [{ source: "ops", target: "shop-d0", relationType: "contains", listedOnly: true }] });
  const layout = layOutFlatGraph(model, TOKENS.layout, null, frameOf(model));
  const input = { model, layout, tokens: TOKENS.paint, labels: LABELS, measureText: measure, fontFamily: FACE, zoomFloorScale: 0.5, discRadius: (id: string) => (model.projects.some((p) => p.id === id) ? TOKENS.paint.projectDiscPx : TOKENS.paint.domainDiscPx) };
  const wordsOf = (id: string) => projectBlock(input, model.projects.find((p) => p.id === id)!).map((line) => line.text);

  it("says which mark is a project, that one holds no domain, and which domain is in none", () => {
    expect(wordsOf("shop")).toEqual(["shop", "Project"]);
    expect(wordsOf("empty")).toEqual(["empty", "Project · No domains yet"]);
    expect(restingCaption(LABELS, model, "stray")).toBe("In no project · No dependencies");
    expect(restingCaption(LABELS, model, "shop-d1")).toBe("No dependencies");
    const one = folderOf({ shop: [2] });
    const oneInput = { ...input, model: one, layout: layOutFlatGraph(one, TOKENS.layout, null, frameOf(one)) };
    expect(projectBlock(oneInput, one.projects[0]!).map((line) => line.text), "alone it needs no caption").toEqual(["shop"]);
  });

  it("stands its name under the disc where a domain's title would read as its first line", () => {
    const shop = layout.positions.get("shop")!;
    const far = new Map([...layout.positions].map(([id, at]) => [id, { x: at.x + 9000, y: at.y }]));
    // Nearer than this the title stands over the disc itself, which no side of the name can answer.
    const nearest = domainTitleBlocks(input).get("shop-d0")!.bottomPx + TOKENS.paint.projectDiscPx + 2 * TOKENS.paint.projectNameAirPx;
    const sides = [...Array(300).keys()].filter((gap) => gap > nearest).map((gap) => {
      const positions = new Map(far).set("shop", shop).set("shop-d0", { x: shop.x, y: shop.y - gap / input.zoomFloorScale });
      const [name] = projectBlock({ ...input, layout: { ...layout, positions } }, model.projects.find((p) => p.id === "shop")!);
      const above = domainTitleBlocks(input).get("shop-d0")!.bottomPx - gap;
      return { under: name!.dy > 0, air: name!.box.minY - above };
    });
    expect(sides.filter(({ under }) => under).length, "a title close above").toBeGreaterThan(10);
    expect(sides.at(-1)!.under, "a title far above").toBe(false);
    // The text itself, inside its box's pad, has at least the token's air from the title above it.
    expect(Math.min(...sides.filter(({ under }) => !under).map(({ air }) => air))).toBeGreaterThanOrEqual(TOKENS.paint.projectNameAirPx);
  });

  it("lights a project's own domains and those it lists, and tints only its own", () => {
    const { lit, tinted } = cachedGraphAttention(model, "ops", true) as { lit: ReadonlySet<string>; tinted: ReadonlySet<string> };
    expect(["ops", "ops-d0", "ops-d0-c0", "shop-d0", "shop-d0-c0"].filter((id) => !lit.has(id))).toEqual([]);
    expect(["shop", "shop-d1", "stray"].filter((id) => lit.has(id))).toEqual([]);
    expect([tinted.has("ops-d0"), tinted.has("shop-d0")]).toEqual([true, false]);
  });

  it("gives the lines a block per project to pass beside", () => {
    expect(hubBlocksOf(input).map(({ id }) => id).sort()).toEqual(["empty", "ops", "shop"]);
  });
});

/** What a folder names at each zoom of the camera, in a window its overview fills. */
function crowdOf(model: DialModel, areaPx = frameOf(model).areaPx!) {
  const layout = layOutFlatGraph(model, TOKENS.layout, null, { ...frameOf(model), areaPx });
  const P = TOKENS.paint;
  const floor = Math.min(areaPx.width / (layout.extent.maxX - layout.extent.minX), areaPx.height / (layout.extent.maxY - layout.extent.minY));
  const kindOf = (id: string) => (model.domainById.has(id) ? "domain" : model.capabilityById.has(id) ? "capability" : "project");
  const radiusAt = (scale: number) => {
    const growth = drawnGrowth(model, layout, P, scale / floor, scale);
    return (id: string) => (kindOf(id) === "capability" ? capabilityDiscRadiusPx(layout, model.domainOf.get(id)!, 0, P, scale, growth) : graphDiscRadiusPx(kindOf(id), 0, P, growth));
  };
  const namesAt = (scale: number, focus: string | null = null) => {
    const step = stepScale(zoomStep(scale, P.zoomStepsPerOctave), P.zoomStepsPerOctave);
    const attention = cachedGraphAttention(model, focus, false);
    return admittedNames({
      model, layout, tokens: P, labels: LABELS, measureText: measure, fontFamily: FACE, scale, growth: drawnGrowth(model, layout, P, step / floor, step), elementLabel: () => null, staleByDomain: null,
      lit: attention.lit, focusId: attention.focusId, selected: false, named: attention.named, reach: attention.reach, lines: attention.lines, attentionKey: attention.key,
      discRadius: radiusAt(step), sizesAt: (at: number) => ({ growth: drawnGrowth(model, layout, P, at / floor, at), discRadius: radiusAt(at) }), elementSpacingPx: 0, hubCaption: null, zoomFloorScale: floor,
    });
  };
  const scales = Array.from({ length: 20 }, (_, k) => floor * 2 ** (k / P.zoomStepsPerOctave));
  return { layout, P, floor, kindOf, radiusAt, namesAt, scales };
}

/** The names shown at one zoom step and not at a closer one. */
function goneAgain(pass: readonly { ids: ReadonlySet<string> }[]): string[] {
  return pass.slice(1).flatMap(({ ids }, step) => [...pass[step]!.ids].filter((id) => !ids.has(id)).map((id) => `${id} after ${step}`));
}

describe("the names of a crowded folder of several projects", () => {
  const thirty = folderOf(Object.fromEntries(Array.from({ length: 30 }, (_, k) => [`pack${k}`, [3, 3, 3]])));
  const crowd = crowdOf(thirty);
  const { layout, P, floor, kindOf, radiusAt, namesAt, scales } = crowd;

  it.each([
    ["1300x800", crowd],
    ["1100x700", crowdOf(thirty, { width: 1100, height: 700 })],
  ])("keeps every name off every mark but its own and off every other name, wherever in a zoom step the camera rests, in a window of %s", (_, { layout, floor, radiusAt, namesAt, scales }) => {
    // A step's names are drawn from its low end to its high end, where marks and the room between names are not what they are at its centre.
    const within = scales.flatMap((scale) => [-0.499, -0.25, 0, 0.25, 0.499].map((off) => stepScale(zoomStep(scale, P.zoomStepsPerOctave) + off, P.zoomStepsPerOctave))).filter((scale) => scale >= floor);
    const met = within.flatMap((scale) => {
      const radius = radiusAt(scale);
      const drawn = namesAt(scale).names.map((n) => {
        const at = layout.positions.get(n.id)!;
        const pad = P.namePadPx;
        return { id: n.id, text: n.text, box: { minX: at.x * scale + n.box.minX + pad, maxX: at.x * scale + n.box.maxX - pad, minY: at.y * scale + n.box.minY + pad, maxY: at.y * scale + n.box.maxY - pad } };
      });
      const marks = [...layout.positions].filter(([id]) => !thirty.capabilityOf.has(id));
      return drawn.flatMap((n) => [
        ...marks.filter(([id, at]) => id !== n.id && Math.hypot(Math.max(n.box.minX - at.x * scale, 0, at.x * scale - n.box.maxX), Math.max(n.box.minY - at.y * scale, 0, at.y * scale - n.box.maxY)) < radius(id) - 0.01).map(([id]) => `${n.id} on ${id}`),
        ...drawn.filter((o) => o.id !== n.id && n.box.minX < o.box.maxX && n.box.maxX > o.box.minX && n.box.minY < o.box.maxY && n.box.maxY > o.box.minY).map((o) => `${n.text} on ${o.text}`),
      ]);
    });
    expect(met).toEqual([]);
  });

  it("only adds names as the zoom grows, whichever way it went before, and names every project and domain in the end", () => {
    const passes = [scales, scales.toReversed(), scales].map((pass) => pass.map((scale) => namesAt(scale)));
    for (const pass of [passes[0]!, passes[1]!.toReversed(), passes[2]!]) expect(goneAgain(pass)).toEqual([]);
    const [first, last] = [passes[0]![0]!, passes[0]!.at(-1)!];
    const titles = (of: { ids: ReadonlySet<string> }) => [...of.ids].filter((id) => kindOf(id) !== "capability").length;
    expect(titles(first)).toBeLessThan(120);
    expect(titles(last)).toBe(120);
  });

  it("only adds names in folders where a name beside its own small marks once went and came back", () => {
    let seed = 77;
    const lot = (most: number) => { seed = (seed * 48271) % 2147483647; return seed % most; };
    for (let n = 0; n < 17; n += 1) {
      const count = 2 + lot(40);
      const model = folderOf(Object.fromEntries(Array.from({ length: count }, (_, k) => [`pack${k}`, Array.from({ length: n % 2 ? 1 + lot(4) : lot(8) }, () => lot(6))])));
      if (n !== 12 && n !== 16) continue;
      const crowd = crowdOf(model);
      expect(goneAgain(crowd.scales.map((scale) => crowd.namesAt(scale))), `folder ${n}`).toEqual([]);
    }
  });

  it("names a domain whose four sides are taken at its corner or a little farther out, nearer its own mark than any other mark or name", () => {
    const { ids, names, sides } = namesAt(floor);
    // The four sides alone name 39 of the ninety.
    expect([...thirty.domainById.keys()].filter((id) => ids.has(id)).length).toBeGreaterThanOrEqual(50);
    const glyphs = (n: (typeof names)[number]) => {
      const at = layout.positions.get(n.id)!;
      return { minX: at.x * floor + n.box.minX + P.namePadPx, maxX: at.x * floor + n.box.maxX - P.namePadPx, minY: at.y * floor + n.box.minY + P.namePadPx, maxY: at.y * floor + n.box.maxY - P.namePadPx };
    };
    const radius = radiusAt(floor);
    const others = [
      ...[...layout.positions].filter(([id]) => kindOf(id) !== "capability").map(([id, { x, y }]) => ({ id, minX: x * floor, maxX: x * floor, minY: y * floor, maxY: y * floor, r: radius(id) })),
      ...names.filter(({ id }) => kindOf(id) !== "capability").map((n) => ({ id: n.id, ...glyphs(n), r: 0 })),
    ];
    const spare = names.filter(({ id }) => kindOf(id) === "domain" && sides.get(id)! >= TITLE_SIDES.length);
    expect(spare.length).toBeGreaterThan(0);
    const misread = spare.flatMap((n) => {
      const box = glyphs(n);
      const from = (o: (typeof others)[number]) => Math.hypot(Math.max(box.minX - o.maxX, 0, o.minX - box.maxX), Math.max(box.minY - o.maxY, 0, o.minY - box.maxY)) - o.r;
      const own = from(others.find(({ id }) => id === n.id)!);
      return others.filter((o) => o.id !== n.id && from(o) < own - 0.1).map((o) => `${n.id} nearer ${o.id}`);
    });
    expect(misread).toEqual([]);
  });

  it("names a domain the overview left out once it is pointed at", () => {
    const rest = namesAt(floor).ids;
    const unnamed = [...thirty.domainById.keys()].filter((id) => !rest.has(id));
    expect(unnamed.length).toBeGreaterThan(0);
    expect(unnamed.filter((id) => !namesAt(floor, id).ids.has(id))).toEqual([]);
  });
});

describe("a line past several projects", () => {
  const block = (id: string, x: number, y: number): HubBlock => ({ id, at: { x, y }, halfWidthPx: 40, upPx: 40, downPx: 20 });
  const from: Point = { x: 0, y: 0 };
  const to: Point = { x: 600, y: 0 };
  /** Whether the curve of `bow` enters the block. */
  const enters = (bow: number, hub: HubBlock) => [...Array(201).keys()].some((k) => {
    const t = k / 200;
    const y = 2 * t * (1 - t) * bow * 600;
    return Math.abs(t * 600 - hub.at.x) < hub.halfWidthPx && y > hub.at.y - hub.upPx && y < hub.at.y + hub.downPx;
  });

  it("clears each of them, on whichever side bends it least", () => {
    for (const hubs of [[block("a", 200, 20), block("b", 420, 10)], [block("a", 200, 60), block("b", 420, -60)], [block("a", 300, 0)]]) {
      const bow = bowPastHubs(from, to, 1, hubs, 0.1);
      expect(hubs.filter((hub) => enters(bow, hub)).map(({ id }) => id), `bow ${bow}`).toEqual([]);
    }
  });

  it("keeps the usual bow where nothing stands in its way", () => {
    expect(bowPastHubs(from, to, 1, [block("a", 300, 300), block("b", 100, -200)], 0.1)).toBe(0.1);
  });

  /** The bow of the gap that costs least, every block weighed against every other. */
  function everyGap(a: Point, b: Point, hubs: readonly HubBlock[], bow: number): number {
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const square = dx * dx + dy * dy;
    const blocks = hubs.flatMap((hub) => {
      const [hx, hy] = [hub.at.x - a.x, hub.at.y - a.y];
      const share = (hx * dx + hy * dy) / square;
      if (!(share > 0 && share < 1)) return [];
      const needed = [-1, 1].flatMap((sx) => [-hub.upPx - 6, hub.downPx + 6].map((oy) => {
        const [x, y] = [hx + sx * (hub.halfWidthPx + 6), hy + oy];
        const t = Math.min(0.88, Math.max(0.12, (x * dx + y * dy) / square));
        return (y * dx - x * dy) / square / (2 * t * (1 - t));
      }));
      return [{ centre: (hy * dx - hx * dy) / square / (2 * share * (1 - share)), least: Math.min(...needed), most: Math.max(...needed) }];
    });
    const taken = [bow, ...blocks.flatMap(({ centre }) => [centre - 1e-6, centre + 1e-6])].map((side) => {
      const low = Math.max(-Infinity, ...blocks.filter((o) => o.centre < side).map((o) => o.most));
      const high = Math.min(Infinity, ...blocks.filter((o) => o.centre >= side).map((o) => o.least));
      const at = low <= high ? Math.min(high, Math.max(low, bow)) : (low + high) / 2;
      return { at, cost: Math.abs(at) > 3 * bow ? Infinity : low <= high ? Math.abs(at - bow) : 6 * bow + low - high };
    });
    const best = taken.reduce((one, other) => (other.cost < one.cost ? other : one));
    return Math.max(-3 * bow, Math.min(3 * bow, best.at));
  }

  it("takes the bow weighing every pair of projects would, among as many as three hundred", () => {
    let seed = 11;
    const lot = (most: number) => { seed = (seed * 48271) % 2147483647; return (seed / 2147483647) * most; };
    for (let n = 0; n < 400; n += 1) {
      const hubs = Array.from({ length: 2 + Math.floor(lot(n % 4 === 0 ? 300 : 12)) }, (_, k) => block(String(k), lot(1200), lot(800)));
      const [a, b] = [{ x: lot(1200), y: lot(800) }, { x: lot(1200), y: lot(800) }];
      expect(bowPastHubs(a, b, 1, hubs, 0.1), `folder ${n}`).toBeCloseTo(everyGap(a, b, hubs, 0.1), 9);
    }
  });

  it("finds the same names crossed as asking every piece of every line", () => {
    let seed = 3;
    const lot = (most: number) => { seed = (seed * 48271) % 2147483647; return (seed / 2147483647) * most; };
    const lines = Array.from({ length: 60 }, (_, n) => Float64Array.from({ length: 26 }, (_, k) => (k % 2 === 1 && n % 5 === 0 ? 300 : lot(900))));
    const crosses = lineCrossings(lines, 96);
    const boxes = Array.from({ length: 500 }, () => { const [minX, minY] = [lot(900), lot(900)]; return { minX, minY, maxX: minX + lot(6), maxY: minY + lot(6) }; });
    const all = boxes.map((box) => linesCross(lines, box));
    expect(new Set(all).size, "some are crossed and some are not").toBe(2);
    expect(boxes.map(crosses)).toEqual(all);
  });
});
