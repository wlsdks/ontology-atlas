import { describe, expect, it } from "vitest";
import { layOutTree } from "../../../../../tests/helpers/view-layouts";
import type { TreeInputEdge, TreeInputNode } from "../containment-tree";
import { aimTreeProjector, createTreeProjector, TREE_POSE_REST } from "./tree-camera";
import type { TreeLayout, TreeScreenPoint } from "./tree-shapes";

const concept = (id: string, kind: TreeInputNode["kind"], label = id): TreeInputNode => ({ id, label, kind });
const contains = (parent: string, child: string): TreeInputEdge => ({ source: parent, target: child, kind: "contains", relationType: "contains" });
const dependsOn = (from: string, to: string): TreeInputEdge => ({ source: from, target: to, kind: "depends", relationType: "depends_on" });

/** `domains` domains of 10 capabilities with 8 elements each, with the ids its proportions were set on: lengths vary by a hash of the id. */
function vault(domains: number): [TreeInputNode[], TreeInputEdge[]] {
  const nodes = [concept("project:p", "project")];
  const edges: TreeInputEdge[] = [];
  const hang = (parent: string, id: string, kind: TreeInputNode["kind"]) => {
    nodes.push(concept(id, kind));
    edges.push(contains(parent, id));
    return id;
  };
  for (let d = 0; d < domains; d += 1) {
    const domain = hang("project:p", `domain:${String(d).padStart(2, "0")}`, "domain");
    for (let c = 0; c < 10; c += 1) {
      const capability = hang(domain, `capability:${domain}/${String(c).padStart(3, "0")}`, "capability");
      for (let e = 0; e < 8; e += 1) hang(capability, `element:${capability}/${e}`, "element");
    }
  }
  return [nodes, edges];
}

const point = (layout: TreeLayout, i: number): [number, number, number] => [layout.position[i * 3]!, layout.position[i * 3 + 1]!, layout.position[i * 3 + 2]!];

/** Where a concept stands and how it forks is tested in Rust (`src-tauri/crates/map-layout/tests/tree_view.rs`). */
describe("the tree read from a reply", () => {
  it("names each concept once and its forks not at all, and joins them by their places in the tree", () => {
    const nodes = [
      concept("project:p", "project", "Project"),
      concept("domain:d", "domain", "Domain"),
      concept("capability:a", "capability", "A"),
      concept("capability:b", "capability", "B"),
      concept("element:a1", "element", "A1"),
      concept("capability:orphan", "capability", "Orphan"),
    ];
    const edges = [contains("project:p", "domain:d"), contains("domain:d", "capability:a"), contains("domain:d", "capability:b"), contains("capability:a", "element:a1"), dependsOn("element:a1", "capability:b")];
    const { model, position, control, bound, widthStart, reach } = layOutTree(nodes, edges);
    const at = (id: string) => model.indexOf.get(id)!;

    expect(model.ids.filter((id) => id !== null).toSorted()).toEqual(nodes.map((n) => n.id).toSorted());
    for (const { id, label, kind } of nodes) expect([model.labels[at(id)], model.kinds[at(id)]], id).toEqual([label, kind]);
    expect([model.ids[model.looseRoot], model.labels[model.looseRoot], model.kinds[model.looseRoot]]).toEqual([null, "", "fork"]);
    expect([model.parent[0], model.parent[at("domain:d")], model.parent[at("element:a1")]]).toEqual([-1, 0, at("capability:a")]);
    expect(model.subtreeEnd[0]).toBe(model.count);
    expect([model.concepts[0], model.capabilities[at("domain:d")], model.elements[at("domain:d")]]).toEqual([6, 2, 1]);
    expect(Array.from(model.needs.subarray(model.needsStart[at("element:a1")]!, model.needsStart[at("element:a1") + 1]!))).toEqual([at("capability:b")]);
    expect(Array.from(model.usedBy.subarray(model.usedByStart[at("capability:b")]!, model.usedByStart[at("capability:b") + 1]!))).toEqual([at("element:a1")]);
    expect([position, control, bound, widthStart, reach].map((column) => column.length / model.count)).toEqual([3, 6, 4, 1, 1]);
    expect(Math.max(...reach)).toBe(1);
  });

  it("gives a folder with no project a trunk without an id", () => {
    const { model } = layOutTree([concept("domain:d", "domain")], []);
    expect([model.ids[0], model.labels[0], model.kinds[0], model.parent[0]]).toEqual([null, "", "project", -1]);
    expect(model.indexOf.get("domain:d")).toBe(1);
  });

  it("is a tree of no nodes for an empty folder", () => {
    const { model } = layOutTree([], []);
    expect([model.count, model.looseRoot, model.indexOf.size]).toEqual([0, -1, 0]);
  });

  it("shows a landscape silhouette over a full turn at the rest pose with 4 and 8 domains", () => {
    const canvas = { width: 1500, height: 1150 };
    const projector = createTreeProjector();
    const seen: TreeScreenPoint = { x: 0, y: 0, scale: 1, depth: 0 };
    for (const domains of [4, 8] as const) {
      const layout = layOutTree(...vault(domains));
      let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
      for (let step = 0; step < 72; step += 1) {
        aimTreeProjector(projector, layout, { ...TREE_POSE_REST, yaw: (step * Math.PI) / 36 }, canvas, { x: 0, y: 0, ...canvas });
        for (let i = 0; i < layout.model.count; i += 1) {
          projector.project(...point(layout, i), seen);
          left = Math.min(left, seen.x); right = Math.max(right, seen.x); top = Math.min(top, seen.y); bottom = Math.max(bottom, seen.y);
        }
      }
      const ratio = (right - left) / (bottom - top);
      expect(ratio, `${domains} domains`).toBeGreaterThanOrEqual(1.3);
      expect(ratio, `${domains} domains`).toBeLessThanOrEqual(1.8);
    }
  });
});
