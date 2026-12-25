import { expect, it } from "vitest";

import { sourceMarkOf } from "./source-mark";

const page = (unhashed?: boolean) => ({ slug: "wiki/a", title: "A", freshness: "behind" as const, ...(unhashed ? { unhashed } : {}) });

it.each([
  ["a source no page cites", { state: "not-compiled" as const }, "rowNoPage"],
  ["a source a page cites and none is about", { state: "not-compiled" as const, writeUps: [page()] }, "rowCitedOnly"],
  ["a source that changed after a page recorded it", { state: "stale" as const, writeUps: [page(true), page()] }, "rowChanged"],
  ["a source whose pages recorded nothing of it", { state: "stale" as const, writeUps: [page(true)] }, "rowUnsure"],
  ["a source a page recorded nothing of, cited by a saved answer", { state: "stale" as const, writeUps: [page(true), { ...page(), freshness: "unchecked" as const }] }, "rowUnsure"],
  ["a source written up as it is", { state: "compiled" as const, writeUps: [page()] }, null],
])("marks %s", (_what, row, mark) => {
  expect(sourceMarkOf(row)).toBe(mark);
});
