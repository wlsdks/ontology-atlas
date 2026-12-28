import { describe, expect, it } from "vitest";

import type { GitPastCommit } from "@/shared/lib/git/repository/history";

import type { LandedRow } from "./landed-rows";
import { commitItems, fileItems } from "./list-items";

const shape = (items: ReturnType<typeof fileItems>) =>
  items.map((item) => (item.kind === "row" ? item.index : item.kind === "heading" ? item.text : item.kind));

describe("list items", () => {
  it("puts a heading, or only its space, before each group of files", () => {
    const groups = [{ heading: "src", start: 0, end: 2 }, { heading: null, start: 2, end: 3 }];
    const items = fileItems(groups, (index) => `file ${index}`);
    expect(shape(items)).toEqual(["src", 0, 1, "gap", 2]);
    expect(items.map((item) => item.height)).toEqual([34, 28, 28, 10, 28]);
    expect(new Set(items.map((item) => item.key)).size).toBe(items.length);
  });

  it("names each day once, and again when it returns after another; one text stands once", () => {
    const at = (hash: string, day: string): LandedRow => ({ kind: "landed", isOpen: false, commit: { hash, isoTime: day } as GitPastCommit });
    const rows = [at("a", "22"), at("b", "22"), at("c", "21"), at("d", "22")];
    expect(shape(commitItems(rows, (day) => ({ text: day, beside: null })))).toEqual(["22", 0, 1, "21", 2, "22", 3]);
    expect(shape(commitItems(rows, () => ({ text: "2 commits", beside: null })))).toEqual(["2 commits", 0, 1, 2, 3]);
  });

  it("cuts over the commit where the branch left, before the day that begins with it", () => {
    const at = (hash: string, day: string): LandedRow => ({ kind: "landed", isOpen: false, commit: { hash, isoTime: day } as GitPastCommit });
    const rows = [at("a", "22"), at("b", "22"), at("c", "21")];
    const cutAt = (hash: string) => shape(commitItems(rows, (day) => ({ text: day, beside: null }), hash));
    expect(cutAt("c")).toEqual(["22", 0, 1, "cut", "21", 2]);
    expect(cutAt("a")).toEqual(["cut", "22", 0, 1, "21", 2]);
    expect(cutAt("elsewhere")).toEqual(["22", 0, 1, "21", 2]);
  });

  it("puts room under what an opened merge brought, and no day between them", () => {
    const commit = (hash: string, day: string) => ({ hash, isoTime: day }) as GitPastCommit;
    const rows: LandedRow[] = [
      { kind: "landed", isOpen: true, commit: commit("m", "22") },
      { kind: "merged", merge: "m", isFirst: true, isLast: true, commit: commit("a", "20") },
      { kind: "landed", isOpen: false, commit: commit("b", "22") },
    ];
    expect(shape(commitItems(rows, (day) => ({ text: day, beside: null })))).toEqual(["22", 0, 1, "gap", 2]);
  });
});
