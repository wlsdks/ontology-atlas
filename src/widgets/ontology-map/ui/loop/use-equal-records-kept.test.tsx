import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { sameFlatRecords, useEqualRecordsKept } from "./use-equal-records-kept";

interface Concept {
  id: string;
  size: number;
  stale?: boolean;
}

/** A fresh derivation of the same graph: new arrays and new records, every field equal. */
const derive = (): Concept[] => [
  { id: "domains/billing", size: 3 },
  { id: "capabilities/invoice", size: 1, stale: false },
];

describe("useEqualRecordsKept", () => {
  it("hands the world one list across re-derivations of an unchanged graph", () => {
    const { result, rerender } = renderHook(({ records, scope }) => useEqualRecordsKept(records, scope), {
      initialProps: { records: derive(), scope: "folder-a" as string | null },
    });
    const seen = new Set([result.current]);
    for (let publish = 0; publish < 5; publish += 1) {
      rerender({ records: derive(), scope: "folder-a" });
      seen.add(result.current);
    }
    expect(seen.size).toBe(1);
  });

  it("hands over the new list when a field changes, and keeps it after", () => {
    const { result, rerender } = renderHook(({ records }) => useEqualRecordsKept(records, "folder-a"), {
      initialProps: { records: derive() },
    });
    const first = result.current;
    const changed = derive();
    changed[1] = { ...changed[1]!, stale: true };
    rerender({ records: changed });
    expect(result.current).toBe(changed);
    rerender({ records: derive().map((concept, index) => (index === 1 ? { ...concept, stale: true } : concept)) });
    expect(result.current).toBe(changed);
    expect(result.current).not.toBe(first);
  });

  it("hands over the new list for another folder with the same graph", () => {
    const { result, rerender } = renderHook(({ records, scope }) => useEqualRecordsKept(records, scope), {
      initialProps: { records: derive(), scope: "folder-a" as string | null },
    });
    const next = derive();
    rerender({ records: next, scope: "folder-b" });
    expect(result.current).toBe(next);
  });
});

describe("sameFlatRecords", () => {
  it("tells apart lists that differ in length, a field, or a field present on one side only", () => {
    expect(sameFlatRecords(derive(), derive())).toBe(true);
    expect(sameFlatRecords(derive(), derive().slice(1))).toBe(false);
    expect(sameFlatRecords(derive(), derive().map((concept) => ({ ...concept, size: concept.size + 1 })))).toBe(false);
    expect(sameFlatRecords([{ id: "a", stale: undefined }], [{ id: "a", size: undefined }])).toBe(false);
  });
});
