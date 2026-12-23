import { describe, expect, it } from "vitest";

import { readVaultMapSummary } from "@/shared/lib/vault-folder/map-summary";
import { folderOfDocs, mapSummaryOf, type WrittenNote } from "@/tests/helpers/ontology-through-rust";

/** The picture a listed folder shows before it is opened: packed by Rust, read back by the page. */

const shop: WrittenNote[] = [
  { slug: "shop", title: "Shop", frontmatter: { kind: "project", domains: ["domains/payments", "domains/orders"] } },
  { slug: "domains/payments", title: "Payments", frontmatter: { kind: "domain", capabilities: ["capabilities/refund"] } },
  { slug: "domains/orders", title: "Orders", frontmatter: { kind: "domain" } },
  { slug: "capabilities/refund", title: "Refund", frontmatter: { kind: "capability", domain: "domains/payments", elements: ["elements/refund-ts", "elements/ledger-ts"], relates: ["domains/orders"] } },
  { slug: "elements/refund-ts", title: "refund.ts", frontmatter: { kind: "element" } },
  { slug: "wiki/notes", title: "Notes", frontmatter: {} },
  { slug: "README", title: "Read me", frontmatter: { kind: "vault-readme" } },
];

function byteLength(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

/** A large folder: `domains` domains, each with capabilities, each with elements, all related. */
function largeVault(domains: number, capabilities: number, elements: number, title = (slug: string) => slug): WrittenNote[] {
  const docs: WrittenNote[] = [{ slug: "project", title: title("project"), frontmatter: { kind: "project" } }];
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

describe("the map summary Rust keeps of a folder", () => {
  it("counts the map's concepts per kind, one no note defines among them, adding up to the folder's concept count", async () => {
    const summary = await mapSummaryOf(shop);
    expect(summary.counts).toEqual({ project: 1, domain: 2, capability: 1, element: 2 });
    const total = Object.values(summary.counts).reduce((sum, count) => sum + count, 0);
    expect(total).toBe((await folderOfDocs(shop)).manifest.contents!.conceptCount);
  });

  it("puts the project first, names the first ring, and keeps containment and relations", async () => {
    const picture = readVaultMapSummary(await mapSummaryOf(shop))!;
    expect(picture.nodes.map((node) => node.kind)).toEqual(["project", "domain", "domain", "capability", "element", "element"]);
    expect([...picture.labels.values()].sort()).toEqual(["Orders", "Payments"]);
    expect([...picture.held!.entries()].map(([index, total]) => [picture.labels.get(index), total]).sort()).toEqual([["Orders", 0], ["Payments", 3]]);
    // Five containment edges, parent first, then the capability's relation to the other domain.
    expect(picture.edges).toHaveLength(6);
    expect(picture.treeEdgeCount).toBe(5);
    for (const [parent, child] of picture.edges.slice(0, 5)) expect(parent).toBeLessThan(child);
  });

  it("is the same summary for the same files in any order", async () => {
    expect(await mapSummaryOf([...shop].reverse())).toEqual(await mapSummaryOf(shop));
  });

  it("keeps a folder with no project as its first ring, each domain holding its own", async () => {
    const picture = readVaultMapSummary(await mapSummaryOf([
      { slug: "a", frontmatter: { kind: "domain" } },
      { slug: "b", frontmatter: { kind: "capability", domain: "a" } },
    ]))!;
    expect(picture.nodes.map((node) => node.kind)).toEqual(["domain", "capability"]);
    expect([...picture.held!.entries()]).toEqual([[0, 1]]);
  });

  it("stays inside its limits for a large folder with long names", async () => {
    const longTitle = () => "결제 승인과 환불을 다루는 아주 긴 이름의 도메인 📦📦📦📦";
    const docs = largeVault(40, 12, 6, longTitle);
    const summary = await mapSummaryOf(docs);
    const picture = readVaultMapSummary(summary)!;
    expect(picture.nodes).toHaveLength(200);
    expect(picture.edges.length).toBeLessThanOrEqual(300);
    expect(picture.labels.size).toBeLessThanOrEqual(24);
    for (const label of picture.labels.values()) expect(Array.from(label).length).toBeLessThanOrEqual(24);
    expect(byteLength(summary)).toBeLessThanOrEqual(4096);
    // The census still counts every concept, not only the ones drawn.
    expect(Object.values(summary.counts).reduce((sum, count) => sum + count, 0)).toBe(docs.length);
  });

  it("fills the cap one member from each domain in turn, so no domain is left empty", async () => {
    const picture = readVaultMapSummary(await mapSummaryOf(largeVault(20, 10, 4)))!;
    const kinds = picture.nodes.map((node) => node.kind);
    expect(kinds.filter((kind) => kind === "domain")).toHaveLength(20);
    const membersPerDomain = new Map<number, number>();
    for (const [parent, child] of picture.edges.slice(0, picture.treeEdgeCount)) {
      if (picture.nodes[parent].kind === "domain") membersPerDomain.set(parent, (membersPerDomain.get(parent) ?? 0) + (child > 0 ? 1 : 0));
    }
    const drawn = [...membersPerDomain.values()];
    expect(drawn).toHaveLength(20);
    // 179 places shared by 20 domains: nine each, and one more for the first few.
    expect(Math.max(...drawn) - Math.min(...drawn)).toBeLessThanOrEqual(1);
  });

  it("gives every one of nine domains members on a 600-concept folder, the biggest no longer taking the budget", async () => {
    const sizes = [130, 96, 84, 70, 66, 58, 40, 34, 18];
    const docs: WrittenNote[] = [{ slug: "project", frontmatter: { kind: "project" } }];
    sizes.forEach((size, d) => {
      docs.push({ slug: `domains/d${d}`, title: `Domain ${d}`, frontmatter: { kind: "domain" } });
      for (let m = 0; m < size; m += 1) docs.push({ slug: `capabilities/d${d}-${String(m).padStart(3, "0")}`, frontmatter: { kind: "capability", domain: `domains/d${d}` } });
    });
    const picture = readVaultMapSummary(await mapSummaryOf(docs))!;
    expect(picture.nodes).toHaveLength(200);
    const holderOf = new Map(picture.edges.slice(0, picture.treeEdgeCount).map(([parent, child]) => [child, parent]));
    for (const [index, total] of picture.held!) {
      const drawn = [...holderOf.values()].filter((parent) => parent === index).length;
      expect(drawn, picture.labels.get(index)).toBeGreaterThanOrEqual(Math.min(total, 18));
    }
    // Each domain's total counts its whole share of the folder, drawn or not.
    expect([...picture.held!.values()].sort((a, b) => b - a)).toEqual(sizes);
  });

  it("keeps a total and a name for at most the 24 biggest first-ring domains", async () => {
    const docs: WrittenNote[] = [{ slug: "project", frontmatter: { kind: "project" } }];
    for (let d = 0; d < 30; d += 1) {
      docs.push({ slug: `domains/d${String(d).padStart(2, "0")}`, title: `Domain ${d}`, frontmatter: { kind: "domain" } });
      for (let m = 0; m < d; m += 1) docs.push({ slug: `capabilities/d${d}-${m}`, frontmatter: { kind: "capability", domain: `domains/d${String(d).padStart(2, "0")}` } });
    }
    const picture = readVaultMapSummary(await mapSummaryOf(docs))!;
    expect(picture.held!.size).toBe(24);
    expect(Math.min(...picture.held!.values())).toBe(30 - 24);
    expect([...picture.held!.keys()].every((index) => picture.labels.has(index))).toBe(true);
  });

  it("feeds the kept domains before the rest past 24 domains, so every island draws members", async () => {
    for (const domains of [60, 150]) {
      const docs: WrittenNote[] = [{ slug: "project", frontmatter: { kind: "project" } }];
      for (let d = 0; d < domains; d += 1) {
        const slug = `domains/d${String(d).padStart(3, "0")}`;
        docs.push({ slug, title: `Domain ${d}`, frontmatter: { kind: "domain" } });
        // The biggest domains sort last, so a ring-order fill would reach them last.
        for (let m = 0; m < 5 + d * 4; m += 1) docs.push({ slug: `elements/d${d}-${m}`, frontmatter: { kind: "element", domain: slug } });
      }
      const picture = readVaultMapSummary(await mapSummaryOf(docs))!;
      const drawnUnder = new Map<number, number>();
      for (const [parent] of picture.edges.slice(0, picture.treeEdgeCount)) drawnUnder.set(parent, (drawnUnder.get(parent) ?? 0) + 1);
      expect(picture.held!.size, `${domains} domains`).toBe(24);
      for (const index of picture.held!.keys()) expect(drawnUnder.get(index) ?? 0, `${domains} domains, node ${index}`).toBeGreaterThan(0);
      expect(Math.min(...picture.held!.values())).toBe(5 + (domains - 24) * 4);
    }
  });

  it("stays inside its bytes whatever the names hold, and keeps no control character in one", async () => {
    const vault = (title: (d: number) => string): WrittenNote[] => {
      const docs: WrittenNote[] = [{ slug: "project", title: "P", frontmatter: { kind: "project" } }];
      for (let d = 0; d < 40; d += 1) {
        docs.push({ slug: `domains/d${d}`, title: title(d), frontmatter: { kind: "domain" } });
        for (let c = 0; c < 12; c += 1) docs.push({ slug: `capabilities/d${d}-c${c}`, frontmatter: { kind: "capability", domain: `domains/d${d}`, relates: [`domains/d${(d + 1) % 40}`, `domains/d${(d + 2) % 40}`], dependencies: [`capabilities/d${(d + 3) % 40}-c${c}`] } });
      }
      return docs;
    };
    for (const title of [(d: number) => "📦".repeat(30) + d, (d: number) => "\u0001".repeat(30) + d, (d: number) => "\u200b\u0007결".repeat(30) + d]) {
      const summary = await mapSummaryOf(vault(title));
      expect(byteLength(summary)).toBeLessThanOrEqual(4096);
      expect(summary.labels.every(([, label]) => !/[\p{Cc}\p{Cf}]/u.test(label))).toBe(true);
      expect(readVaultMapSummary(summary)!.held!.size).toBe(24);
    }
  });

  it("keeps the first ring's domains before parentless capabilities when the cap binds, and names them", async () => {
    const docs: WrittenNote[] = [{ slug: "project", frontmatter: { kind: "project" } }];
    for (let d = 0; d < 6; d += 1) docs.push({ slug: `domains/d${d}`, title: `Domain ${d}`, frontmatter: { kind: "domain" } });
    for (let c = 0; c < 250; c += 1) docs.push({ slug: `capabilities/c${String(c).padStart(3, "0")}`, title: `Cap ${c}`, frontmatter: { kind: "capability" } });
    const picture = readVaultMapSummary(await mapSummaryOf(docs))!;
    expect(picture.nodes.filter((node) => node.kind === "domain")).toHaveLength(6);
    expect([...picture.labels.values()].slice(0, 6)).toEqual(Array.from({ length: 6 }, (_, d) => `Domain ${d}`));
  });

  it("summarizes a hub holding twenty thousand parentless concepts", async () => {
    const docs: WrittenNote[] = [{ slug: "p", frontmatter: { kind: "project" } }];
    for (let i = 0; i < 20_000; i += 1) docs.push({ slug: `e${i}`, frontmatter: { kind: "element" } });
    const picture = readVaultMapSummary(await mapSummaryOf(docs))!;
    expect(picture.nodes).toHaveLength(200);
  });

  it("resolves a reference as the map does: by its slugified name or the file's own slug", async () => {
    const picture = readVaultMapSummary(await mapSummaryOf([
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

  it("holds no file body or path, only kinds, places, relations and first-ring names", async () => {
    const summary = await mapSummaryOf([{ slug: "secret/plan", title: "Plan", frontmatter: { kind: "project", note: "private words" } }]);
    expect(JSON.stringify(summary)).not.toContain("private words");
    expect(JSON.stringify(summary)).not.toContain("secret/plan");
  });
});
