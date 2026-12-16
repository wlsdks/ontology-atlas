import { describe, expect, it } from "vitest";

import { createKeeper, keepEqualItems, keepEqualSet, sameRecord, sharesItem } from "./keep-if-equal";

interface Item {
  id: string;
  label: string;
  tags: string[];
}
const item = (id: string, label = id, tags: string[] = ["a"]): Item => ({ id, label, tags });
const list = () => [item("one"), item("two"), item("three")];
const byId = (one: Item) => one.id;

describe("keepEqualItems", () => {
  it("returns the earlier list when every item is equal in its place", () => {
    const first = list();
    expect(keepEqualItems(first, list(), byId)).toBe(first);
  });

  it("keeps the object of every item beside a changed one", () => {
    const first = list();
    const next = list();
    next[1] = item("two", "Two, renamed");
    const kept = keepEqualItems(first, next, byId);
    expect(kept).not.toBe(first);
    expect(kept.map((one, at) => one === first[at])).toEqual([true, false, true]);
    expect(kept[1]).toBe(next[1]);
  });

  it("keeps the objects that moved when an item is added or removed, and hands over a new list", () => {
    const first = list();
    const added = keepEqualItems(first, [item("zero"), ...list()], byId);
    expect(added.slice(1)).toEqual(first);
    expect(added.slice(1).every((one, at) => one === first[at])).toBe(true);
    const removed = keepEqualItems(first, list().slice(1), byId);
    expect(removed).not.toBe(first);
    expect(removed[0]).toBe(first[1]);
  });

  it("hands over a new list when only the order changed, or when the list emptied", () => {
    const first = list();
    const [one, two, three] = list();
    const swapped = keepEqualItems(first, [two!, one!, three!], byId);
    expect(swapped.map(byId)).toEqual(["two", "one", "three"]);
    expect(swapped).not.toBe(first);
    expect(keepEqualItems(first, [], byId)).toEqual([]);
  });

  it("tells apart two items of one key with different content", () => {
    const first = [item("twin", "left"), item("twin", "right")];
    const kept = keepEqualItems(first, [item("twin", "right"), item("twin", "left")], byId);
    expect(kept.map((one) => one.label)).toEqual(["right", "left"]);
  });
});

describe("sameRecord", () => {
  it("compares a list or a plain record of primitives by its members", () => {
    expect(sameRecord({ a: 1, names: { ko: "x" }, ids: ["p"] }, { a: 1, names: { ko: "x" }, ids: ["p"] })).toBe(true);
    expect(sameRecord({ names: { ko: "x" } }, { names: { ko: "y" } })).toBe(false);
    expect(sameRecord({ ids: ["p"] }, { ids: ["p", "q"] })).toBe(false);
  });

  it("never calls equal what it cannot read: a field on one side only, another class, a deeper list", () => {
    expect(sameRecord({ a: undefined }, { b: undefined })).toBe(false);
    expect(sameRecord({ at: new Date(0) }, { at: new Date(0) })).toBe(false);
    expect(sameRecord({ deep: [["x"]] }, { deep: [["x"]] })).toBe(false);
  });
});

describe("keepEqualSet", () => {
  it("returns the earlier set for the same members and the new one otherwise", () => {
    const first = new Set(["a", "b"]);
    expect(keepEqualSet(first, new Set(["b", "a"]))).toBe(first);
    const other = new Set(["a", "c"]);
    expect(keepEqualSet(first, other)).toBe(other);
    const grown = new Set(["a", "b", "c"]);
    expect(keepEqualSet(first, grown)).toBe(grown);
  });
});

describe("createKeeper", () => {
  it("compares each result with the one it last returned", () => {
    const keep = createKeeper<ReadonlySet<string>>(keepEqualSet);
    const first = keep(new Set(["a"]));
    expect(keep(new Set(["a"]))).toBe(first);
    const second = keep(new Set(["b"]));
    expect(second).not.toBe(first);
    expect(keep(new Set(["b"]))).toBe(second);
  });
});

describe("sharesItem", () => {
  it("is true only for lists that hold one same object in one place", () => {
    const first = list();
    expect(sharesItem(first, [item("one"), first[1]!])).toBe(true);
    expect(sharesItem(first, list())).toBe(false);
    expect(sharesItem([], [])).toBe(false);
  });
});
