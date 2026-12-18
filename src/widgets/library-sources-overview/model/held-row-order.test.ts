import { describe, expect, it } from "vitest";

import { holdOrder, rowsInHeldOrder } from "./held-row-order";
import type { TableRow } from "@/shared/lib/open-vault/library-protocol";

function row(key: string): TableRow {
  return { key, kind: "folder", name: key, total: 0, byState: [0, 0, 0, 0, 0, 0], waiting: 0, latestDay: null, alike: null };
}

describe("holdOrder", () => {
  const previous = { keys: ["a", "b"], grouping: "folder", sort: { column: "waiting", descending: true } } as const;

  it("returns the very same object while the keys are unchanged", () => {
    expect(holdOrder(previous, ["a", "b"])).toBe(previous);
  });

  it("keeps the grouping and the sort when a key moved or was added", () => {
    expect(holdOrder(previous, ["b", "a"])).toEqual({ ...previous, keys: ["b", "a"] });
    expect(holdOrder(previous, ["a", "b", "c"]).keys).toEqual(["a", "b", "c"]);
  });
});

describe("rowsInHeldOrder", () => {
  it("draws rows in the held order, however the rows arrive", () => {
    const ordered = rowsInHeldOrder([row("c"), row("a"), row("b")], ["a", "b", "c"]);
    expect(ordered.map((item) => item.key)).toEqual(["a", "b", "c"]);
  });

  it("puts a row that joined after the order was held last, and skips a key whose row left", () => {
    const ordered = rowsInHeldOrder([row("new"), row("b"), row("a")], ["a", "gone", "b"]);
    expect(ordered.map((item) => item.key)).toEqual(["a", "b", "new"]);
  });
});
