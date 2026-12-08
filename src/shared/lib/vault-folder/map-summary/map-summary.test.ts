import { describe, expect, it } from "vitest";

import { countVaultContents } from "../vault-shape";
import {
  MAP_SUMMARY_LABEL_MAX_CHARS,
  MAP_SUMMARY_MAX_BYTES,
  MAP_SUMMARY_MAX_EDGES,
  MAP_SUMMARY_MAX_LABELS,
  MAP_SUMMARY_MAX_NODES,
  readVaultMapSummary,
  summarizeVaultMap,
  type MapSummaryDoc,
} from "./map-summary";

const shop: MapSummaryDoc[] = [
  { slug: "shop", title: "Shop", frontmatter: { kind: "project", domains: ["domains/payments", "domains/orders"] } },
  { slug: "domains/payments", title: "Payments", frontmatter: { kind: "domain", capabilities: ["capabilities/refund"] } },
  { slug: "domains/orders", title: "Orders", frontmatter: { kind: "domain" } },
  { slug: "capabilities/refund", title: "Refund", frontmatter: { kind: "capability", domain: "domains/payments", elements: ["elements/refund-ts"], relates: ["domains/orders"] } },
  { slug: "elements/refund-ts", title: "refund.ts", frontmatter: { kind: "element" } },
  { slug: "wiki/notes", title: "Notes", frontmatter: { kind: "domain" } },
  { slug: "README", title: "Read me", frontmatter: { kind: "vault-readme" } },
];

function byteLength(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

/** A large folder: `domains` domains, each with capabilities, each with elements, all related. */
function largeVault(domains: number, capabilities: number, elements: number, title = (slug: string) => slug): MapSummaryDoc[] {
  const docs: MapSummaryDoc[] = [{ slug: "project", title: title("project"), frontmatter: { kind: "project" } }];
  for (let d = 0; d < domains; d += 1) {
    docs.push({ slug: `domains/d${d}`, title: title(`domain ${d}`), frontmatter: { kind: "domain" } });
    for (let c = 0; c < capabilities; c += 1) {
      const capability = `capabilities/d${d}-c${c}`;
      const held = Array.from({ length: elements }, (_, e) => `elements/d${d}-c${c}-e${e}`);
      docs.push({ slug: capability, title: title(capability), frontmatter: { kind: "capability", domain: `domains/d${d}`, elements: held, relates: [`domains/d${(d + 1) % domains}`], dependencies: [`capabilities/d${(d + 2) % domains}-c${c}`] } });
      for (const element of held) docs.push({ slug: element, title: title("element"), frontmatter: { kind: "element", dependencies: [capability] } });
    }
  }
  return docs;
}

describe("summarizeVaultMap", () => {
  it("counts the map's concepts per kind, adding up to the folder's concept count", () => {
    const summary = summarizeVaultMap(shop);
    expect(summary.counts).toEqual({ project: 1, domain: 2, capability: 1, element: 1 });
    const total = Object.values(summary.counts).reduce((sum, count) => sum + count, 0);
    expect(total).toBe(countVaultContents(shop).conceptCount);
  });

  it("puts the project at the centre, names the first ring, and keeps containment and relations", () => {
    const picture = readVaultMapSummary(summarizeVaultMap(shop))!;
    expect(picture.nodes.map((node) => node.kind)).toEqual(["project", "domain", "domain", "capability", "element"]);
    expect(Math.abs(picture.nodes[0].x)).toBeLessThan(0.01);
    expect(Math.abs(picture.nodes[0].y)).toBeLessThan(0.01);
    expect([...picture.labels.values()].sort()).toEqual(["Orders", "Payments"]);
    // Four containment edges, parent first, then the capability's relation to the other domain.
    expect(picture.edges).toHaveLength(5);
    expect(picture.treeEdgeCount).toBe(4);
    for (const [parent, child] of picture.edges.slice(0, 4)) expect(parent).toBeLessThan(child);
  });

  it("is the same summary for the same files in any order", () => {
    expect(summarizeVaultMap([...shop].reverse())).toEqual(summarizeVaultMap(shop));
  });

  it("draws a folder with no project around an empty centre", () => {
    const picture = readVaultMapSummary(summarizeVaultMap([
      { slug: "a", frontmatter: { kind: "domain" } },
      { slug: "b", frontmatter: { kind: "capability", domain: "a" } },
    ]))!;
    expect(picture.nodes.map((node) => node.kind)).toEqual(["domain", "capability"]);
    expect(Math.hypot(picture.nodes[0].x, picture.nodes[0].y)).toBeGreaterThan(0.2);
  });

  it("stays inside its limits for a large folder with long names", () => {
    const longTitle = () => "결제 승인과 환불을 다루는 아주 긴 이름의 도메인 📦📦📦📦";
    const docs = largeVault(40, 12, 6, longTitle);
    const summary = summarizeVaultMap(docs);
    const picture = readVaultMapSummary(summary)!;
    expect(picture.nodes).toHaveLength(MAP_SUMMARY_MAX_NODES);
    expect(picture.edges.length).toBeLessThanOrEqual(MAP_SUMMARY_MAX_EDGES);
    expect(picture.labels.size).toBeLessThanOrEqual(MAP_SUMMARY_MAX_LABELS);
    for (const label of picture.labels.values()) expect(Array.from(label).length).toBeLessThanOrEqual(MAP_SUMMARY_LABEL_MAX_CHARS);
    expect(byteLength(summary)).toBeLessThanOrEqual(MAP_SUMMARY_MAX_BYTES);
    // The census still counts every concept, not only the ones drawn.
    expect(Object.values(summary.counts).reduce((sum, count) => sum + count, 0)).toBe(countVaultContents(docs).conceptCount);
  });

  it("drops the outer ring first when the cap binds", () => {
    const picture = readVaultMapSummary(summarizeVaultMap(largeVault(20, 10, 4)))!;
    const kinds = picture.nodes.map((node) => node.kind);
    expect(kinds.filter((kind) => kind === "domain")).toHaveLength(20);
    expect(kinds.filter((kind) => kind === "capability")).toHaveLength(MAP_SUMMARY_MAX_NODES - 21);
    expect(kinds).not.toContain("element");
  });

  it("keeps the first ring's domains before parentless capabilities when the cap binds, and names them", () => {
    const docs: MapSummaryDoc[] = [{ slug: "project", frontmatter: { kind: "project" } }];
    for (let d = 0; d < 6; d += 1) docs.push({ slug: `domains/d${d}`, title: `Domain ${d}`, frontmatter: { kind: "domain" } });
    for (let c = 0; c < 250; c += 1) docs.push({ slug: `capabilities/c${String(c).padStart(3, "0")}`, title: `Cap ${c}`, frontmatter: { kind: "capability" } });
    const picture = readVaultMapSummary(summarizeVaultMap(docs))!;
    expect(picture.nodes.filter((node) => node.kind === "domain")).toHaveLength(6);
    expect([...picture.labels.values()].slice(0, 6)).toEqual(Array.from({ length: 6 }, (_, d) => `Domain ${d}`));
  });

  it("summarizes a hub holding hundreds of thousands of parentless concepts", () => {
    const docs: MapSummaryDoc[] = [{ slug: "p", frontmatter: { kind: "project" } }];
    for (let i = 0; i < 300_000; i += 1) docs.push({ slug: `e${i}`, frontmatter: { kind: "element" } });
    const picture = readVaultMapSummary(summarizeVaultMap(docs))!;
    expect(picture.nodes).toHaveLength(MAP_SUMMARY_MAX_NODES);
  });

  it("resolves a reference as the map does: by its slugified name or the file's own slug", () => {
    const picture = readVaultMapSummary(summarizeVaultMap([
      { slug: "shop", frontmatter: { kind: "project", domains: ["billing"] } },
      { slug: "domains/bill", title: "Billing", frontmatter: { kind: "domain", slug: "billing" } },
      { slug: "domains/payment-flow", title: "Payment flow", frontmatter: { kind: "domain" } },
      { slug: "capabilities/refund", frontmatter: { kind: "capability", domain: "Payment Flow" } },
    ]))!;
    const tree = picture.edges.slice(0, picture.treeEdgeCount);
    const kindAt = (index: number) => picture.nodes[index].kind;
    // The capability hangs from a domain, not from the hub as an orphan would.
    expect(tree.filter(([parent, child]) => kindAt(parent) === "domain" && kindAt(child) === "capability")).toHaveLength(1);
    expect(tree.filter(([parent]) => parent === 0)).toHaveLength(2);
  });

  it("holds no file body or path, only kinds, places, relations and first-ring names", () => {
    const summary = summarizeVaultMap([{ slug: "secret/plan", title: "Plan", frontmatter: { kind: "project", note: "private words" } }]);
    expect(JSON.stringify(summary)).not.toContain("private words");
    expect(JSON.stringify(summary)).not.toContain("secret/plan");
  });
});

describe("readVaultMapSummary", () => {
  it("reads nothing from an older record, another format, or damaged data", () => {
    expect(readVaultMapSummary(undefined)).toBeNull();
    expect(readVaultMapSummary({ ...summarizeVaultMap(shop), format: 2 })).toBeNull();
    expect(readVaultMapSummary({ ...summarizeVaultMap(shop), nodes: "%%%" })).toBeNull();
    expect(readVaultMapSummary({ ...summarizeVaultMap(shop), counts: { project: -1 } })).toBeNull();
  });

  it("drops a stored tree edge that loops or does not run from a parent to a later child", () => {
    const base = summarizeVaultMap([
      { slug: "p", frontmatter: { kind: "project" } },
      { slug: "a", frontmatter: { kind: "domain" } },
      { slug: "b", frontmatter: { kind: "capability", domain: "a" } },
    ]);
    const looped = readVaultMapSummary({ ...base, edges: btoa(String.fromCharCode(0, 1, 1, 2, 2, 1)), tree: 3 })!;
    expect(looped.edges).toEqual([[0, 1], [1, 2]]);
    expect(looped.treeEdgeCount).toBe(2);
    const selfLoop = readVaultMapSummary({ ...base, edges: btoa(String.fromCharCode(0, 1, 1, 1)), tree: 2 })!;
    expect(selfLoop.edges).toEqual([[0, 1]]);
    expect(selfLoop.treeEdgeCount).toBe(1);
  });

  it("drops an edge or label that names a node it does not hold", () => {
    const summary = summarizeVaultMap(shop);
    const picture = readVaultMapSummary({ ...summary, edges: btoa(String.fromCharCode(0, 1, 0, 99)), labels: [[99, "x"], [1, "ok"]] })!;
    expect(picture.edges).toEqual([[0, 1]]);
    expect(picture.treeEdgeCount).toBe(1);
    expect([...picture.labels.entries()]).toEqual([[1, "ok"]]);
  });
});
