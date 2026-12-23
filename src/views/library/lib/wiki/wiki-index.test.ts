import { describe, expect, it } from "vitest";

import type { WikiRow } from "@/shared/lib/open-vault/library-protocol";

import { wikiIndexItems } from "./wiki-index";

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
