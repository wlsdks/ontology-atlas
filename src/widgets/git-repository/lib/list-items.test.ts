import { describe, expect, it } from "vitest";

import type { GitPastCommit } from "@/shared/lib/git/repository/history";

import type { LandedRow } from "./landed-rows";
import { commitItems, placeOfLine, type ListItem } from "./list-items";

const NOW = new Date(2026, 11, 23, 12);
const on = (hash: string, day: number) => ({ hash, isoTime: new Date(2026, 11, day, 9).toISOString() }) as GitPastCommit;
const at = (hash: string, day: number): LandedRow => ({ kind: "landed", isOpen: false, commit: on(hash, day) });

/** A row by its number, with `!` where it says its own date, and a day by its date. */
const shape = (items: readonly ListItem[]) =>
  items.map((item) => (item.kind === "row" ? `${item.index}${item.isOffDay ? "!" : ""}` : item.kind === "day" ? (item.isoTime === null ? "head" : `on ${new Date(item.isoTime).getDate()}`) : item.kind)).join(" ");

describe("list items", () => {
  it("names each older day once, today never, and lets a commit out of its day say its own date", () => {
    expect(shape(commitItems([at("a", 23), at("b", 22), at("c", 22), at("d", 21), at("e", 22)], NOW))).toBe("0 on 22 1 2 on 21 3 4!");
  });

  it("stands a line over what a search found, whatever its day", () => {
    expect(shape(commitItems([at("a", 23), at("b", 22)], NOW, { hasHead: true }))).toBe("head 0 on 22 1");
    expect(shape(commitItems([at("b", 22)], NOW, { hasHead: true }))).toBe("on 22 0");
  });

  it("cuts over the commit where the branch left, before the day that begins with it", () => {
    const rows = [at("a", 22), at("b", 22), at("c", 21)];
    const cutAt = (hash: string) => shape(commitItems(rows, NOW, { cutAt: hash }));
    expect(cutAt("c")).toBe("on 22 0 1 cut on 21 2");
    expect(cutAt("a")).toBe("cut on 22 0 1 on 21 2");
    expect(cutAt("elsewhere")).toBe("on 22 0 1 on 21 2");
  });

  it("puts room under what an opened merge brought, and names the day again where that showed another", () => {
    const rows: LandedRow[] = [
      { kind: "landed", isOpen: true, commit: on("m", 22) },
      { kind: "merged", merge: "m", isFirst: true, isLast: true, commit: on("a", 20) },
      at("b", 22),
    ];
    expect(shape(commitItems(rows, NOW))).toBe("on 22 0 1! gap on 22 2");
    expect(shape(commitItems([rows[0]!, { ...rows[1]!, commit: on("a", 22) } as LandedRow, rows[2]!], NOW))).toBe("on 22 0 1 gap 2");
  });

  it("says of the line in view its day, today as none, or the merge that brought it", () => {
    const rows: LandedRow[] = [at("a", 23), { kind: "landed", isOpen: true, commit: on("m", 22) }, { kind: "merged", merge: "m", isFirst: true, isLast: true, commit: on("b", 20) }, at("c", 22)];
    const items = commitItems(rows, NOW);
    const said = items.map((_, place) => {
      const of = placeOfLine(items, rows, place);
      return "merge" in of ? of.merge.hash : of.day === null ? null : new Date(of.day).getDate();
    });
    expect(said).toEqual([null, 22, 22, "m", 22, 22, 22]);
  });
});
