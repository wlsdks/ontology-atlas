import { describe, expect, it } from "vitest";

import type { WikiRow } from "@/shared/lib/open-vault/library-protocol";

import { wikiIndexDay, wikiIndexItems } from "./wiki-index";

const NOW = new Date(2026, 10, 21, 15, 0, 0).getTime();
const HOUR = 3_600_000;

const row = (slug: string): WikiRow => ({ slug, title: slug, writtenAtMs: null, group: "documents", reasons: [] });

describe("the column as one list", () => {
  it("gives each group its heading and rows, and a line only when rows were left out", () => {
    const items = wikiIndexItems([
      { key: "attention", count: 1, rows: [row("wiki/a")] },
      { key: "documents", count: 9, rows: [row("wiki/a"), row("wiki/b")] },
    ]);
    expect(items.map((item) => [item.type, item.group, item.type === "row" ? item.row.slug : item.count])).toEqual([
      ["heading", "attention", 1], ["row", "attention", "wiki/a"],
      ["heading", "documents", 9], ["row", "documents", "wiki/a"], ["row", "documents", "wiki/b"], ["more", "documents", 9],
    ]);
  });
});

describe("a row's date", () => {
  it("reads as just now, today, yesterday, days ago, then a date", () => {
    expect(wikiIndexDay(NOW - 60_000, NOW)).toEqual({ kind: "now" });
    expect(wikiIndexDay(NOW - 2 * HOUR, NOW)).toEqual({ kind: "today" });
    expect(wikiIndexDay(NOW - 24 * HOUR, NOW)).toEqual({ kind: "yesterday" });
    expect(wikiIndexDay(NOW - 6 * 24 * HOUR, NOW)).toEqual({ kind: "ago", days: 6 });
    expect(wikiIndexDay(NOW - 7 * 24 * HOUR, NOW)).toMatchObject({ kind: "date", otherYear: false });
    expect(wikiIndexDay(null, NOW)).toBeNull();
  });
});
