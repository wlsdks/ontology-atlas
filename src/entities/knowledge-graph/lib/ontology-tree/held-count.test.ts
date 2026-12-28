import { expect, it } from "vitest";

import { heldCount } from "./held-count";
import type { OntologyTreeNode } from "./ontology-tree-node";

const entry = (id: string, ...children: OntologyTreeNode[]): OntologyTreeNode =>
  ({ node: { id, title: id, kind: id.split(":")[0] }, depth: 0, children }) as unknown as OntologyTreeNode;

it("counts what a concept holds through every step, and takes Rust's count for a domain", () => {
  const refund = entry("capability:refund", entry("element:ledger", entry("element:rounding")));
  const pay = entry("domain:pay", refund);
  expect(heldCount(refund, null)).toBe(2);
  expect(heldCount(pay, null)).toBe(3);
  expect(heldCount(pay, new Map([["domain:pay", { domainCount: 0, capabilityCount: 2, elementCount: 2, total: 4 }]]))).toBe(4);
  expect(heldCount(entry("element:card"), null)).toBeNull();
});
