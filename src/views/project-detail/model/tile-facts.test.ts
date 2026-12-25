import { describe, expect, it } from "vitest";
import type { DomainCompositionRow } from "./domain-composition";
import type { ToCheckRow } from "./project-to-check";
import { buildTileFacts, shortPath } from "./tile-facts";

const DAY_MS = 86_400_000;
const NOW = Date.parse("2026-12-09T12:00:00Z");
const ago = (days: number) => new Date(NOW - days * DAY_MS).toISOString();

const domain: DomainCompositionRow = {
  id: "domain:orders",
  title: "Orders",
  definition: null,
  capabilityCount: 4,
  elementCount: 4,
  total: 8,
  capabilities: [
    { id: "capability:checkout", title: "Checkout", docSlug: "c/checkout", elementCount: 2, ownElementCount: 2, elements: [
      { id: "element:gateway", title: "Gateway", docSlug: "e/gateway" },
      { id: "element:service", title: "Service", docSlug: "e/service" },
    ] },
    { id: "capability:cart", title: "Cart", docSlug: "c/cart", elementCount: 1, ownElementCount: 1, elements: [{ id: "element:engine", title: "Engine", docSlug: "e/engine" }] },
    { id: "capability:history", title: "History", docSlug: "c/history", elementCount: 0, ownElementCount: 0, elements: [] },
    { id: "capability:search", title: "Search", docSlug: "c/search", elementCount: 0, ownElementCount: 0, elements: [] },
  ],
  looseElements: [{ id: "element:loose", title: "Loose", docSlug: null }],
};

const toCheckRow = (reason: ToCheckRow["reason"], nodeId: string, extra: Partial<ToCheckRow> = {}): ToCheckRow => ({
  reason,
  nodeId,
  docSlug: null,
  name: nodeId,
  kind: "capability",
  domainName: null,
  ...extra,
});

describe("buildTileFacts", () => {
  it("gives every concept one fact: a capability its drift, change or count, an element its path before a missing definition", () => {
    const rows = [
      toCheckRow("stale", "capability:checkout", { documentChangedAt: ago(6), pathChangedAt: ago(1) }),
      toCheckRow("definition-missing", "capability:checkout"),
      toCheckRow("definition-missing", "capability:search"),
      toCheckRow("definition-missing", "element:engine"),
      toCheckRow("definition-missing", "element:gateway"),
    ];
    const facts = buildTileFacts({
      domains: [domain],
      toCheck: { rows, conceptCount: 3, conceptRows: rows, reviewIds: new Set(), untold: 0, folderReviewCount: 0 },
      changed: { rows: [{ id: "capability:history", name: "History", kind: "capability", agoDays: 2 }, { id: "element:service", name: "Service", kind: "element", agoDays: 0 }], total: 2, changedIds: new Set() },
      nowMs: NOW,
      pathOfDocument: (slug) => (slug === "e/gateway" ? "src/shared/payment/gateway.ts" : null),
    });
    expect(Object.fromEntries(facts)).toEqual({
      "capability:checkout": { kind: "drift", documentAgo: 6, codeAgo: 1, gone: false },
      "element:gateway": { kind: "path", path: "src/shared/payment/gateway.ts" },
      "element:service": { kind: "changed", agoDays: 0 },
      "capability:cart": { kind: "elements", count: 1 },
      "element:engine": { kind: "no-definition" },
      "capability:history": { kind: "changed", agoDays: 2 },
      "capability:search": { kind: "elements", count: 0 },
      "element:loose": { kind: "no-path" },
    });
  });
});

describe("shortPath", () => {
  it("keeps the folder and the file, the part that names it", () => {
    expect(shortPath("src/shared/lib/payment-gateway.ts")).toBe("lib/payment-gateway.ts");
    expect(shortPath("README.md")).toBe("README.md");
  });
});
