import { expect, it } from "vitest";
import type { ConnectionSourceEdge, ConnectionSourceNode } from "@/entities/knowledge-graph";
import { buildFullDetailGroups } from "./full-detail-groups";

/** Field reads of the edges, the work a per-row scan multiplies by the rows. */
const reads = { count: 0 };

function counted(edge: ConnectionSourceEdge): ConnectionSourceEdge {
  return new Proxy(edge, {
    get(target, key, receiver) {
      reads.count += 1;
      return Reflect.get(target, key, receiver);
    },
  });
}

it("builds large detail groups without scanning every edge for each row", () => {
  const nodes: ConnectionSourceNode[] = [{ id: "root", title: "Root", kind: "domain" }];
  const edges: ConnectionSourceEdge[] = [];
  for (let i = 0; i < 1500; i++) {
    const id = `child:${i}`;
    nodes.push({ id, title: `연결 ${i}`, kind: "capability" });
    edges.push(counted({ from: "root", to: id, type: "contains" }));
    edges.push(counted({ from: `leaf:${i}`, to: id, type: "belongs_to" }));
  }
  const groups = buildFullDetailGroups("root", nodes, edges);
  expect(groups.contains.total).toBe(1500);
  // Measured 2026-11-23: 18,000 reads, six an edge; a count per row that scans the edges reads millions.
  expect(reads.count).toBeLessThanOrEqual(10 * edges.length);
});
