import { describe, expect, it } from "vitest";

import { commitItems, fileItems } from "./list-items";

const shape = (items: ReturnType<typeof fileItems>) =>
  items.map((item) => (item.kind === "row" ? item.index : item.kind === "heading" ? item.text : "gap"));

describe("list items", () => {
  it("puts a heading, or only its space, before each group of files", () => {
    const groups = [{ heading: "src", start: 0, end: 2 }, { heading: null, start: 2, end: 3 }];
    const items = fileItems(groups, (index) => `file ${index}`);
    expect(shape(items)).toEqual(["src", 0, 1, "gap", 2]);
    expect(items.map((item) => item.height)).toEqual([34, 28, 28, 10, 28]);
    expect(new Set(items.map((item) => item.key)).size).toBe(items.length);
  });

  it("names each day once, and again when it returns after another; one text stands once", () => {
    const at = (hash: string, isoTime: string) => ({ hash, isoTime });
    const commits = [at("a", "2026-12-22"), at("b", "2026-12-22"), at("c", "2026-12-21"), at("d", "2026-12-22")];
    expect(shape(commitItems(commits, (time) => time))).toEqual(["2026-12-22", 0, 1, "2026-12-21", 2, "2026-12-22", 3]);
    expect(shape(commitItems(commits, () => "2 commits"))).toEqual(["2 commits", 0, 1, 2, 3]);
  });
});
