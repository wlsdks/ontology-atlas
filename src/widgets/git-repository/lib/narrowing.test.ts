import { expect, it } from "vitest";

import { narrow, NOT_NARROWED } from "./narrowing";

const document = { title: null, kind: "capability" };
const rows = [
  { path: "docs-map/capabilities/refund-record.md", document },
  { path: "docs-map/개념/환불.md".normalize("NFD"), document },
  { path: "src/payment/Refund.ts", document: null },
];
const named = (row: { path: string }) => (row.path.endsWith("refund-record.md") ? "환불 기록" : null);
const left = (text: string, documentsOnly = false) => narrow(rows, { text, documentsOnly }, named).map((row) => rows.indexOf(row));

it("finds a file by its name, its folder or what the map calls it", () => {
  expect(left("환불")).toEqual([0, 1]);
  expect(left("refund")).toEqual([0, 2]);
  expect(left(" 기록  capabilities ")).toEqual([0]);
  expect(left("invoice")).toEqual([]);
});

it("keeps the documents alone, and everything while nothing is asked", () => {
  expect(left("", true)).toEqual([0, 1]);
  expect(left("refund", true)).toEqual([0]);
  expect(narrow(rows, { ...NOT_NARROWED, text: "  " }, named)).toBe(rows);
});
