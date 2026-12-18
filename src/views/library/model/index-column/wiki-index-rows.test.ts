import { describe, expect, it } from "vitest";

import type { LibraryWikiPage } from "@/entities/docs-vault";
import type { WikiRow } from "@/shared/lib/open-vault/library-protocol";
import type { WikiIndexItem } from "../../lib/wiki/wiki-index";
import { arrivalStep, groupLabel, itemKey, wikiRowText } from "./wiki-index-rows";

const t = Object.assign(
  (key: string, values?: Record<string, unknown>) => (values ? `${key}${JSON.stringify(values)}` : key),
  { has: (key: string) => key === "report.rule.uncited-fact" },
) as unknown as Parameters<typeof groupLabel>[1];

function row(overrides: Partial<WikiRow> = {}): WikiRow {
  return { slug: "wiki/a", title: "Alpha", writtenAtMs: null, home: "one", reasons: [], ...overrides };
}

const page = (sourcePaths: string[] = [], summary?: string): LibraryWikiPage => ({
  slug: "wiki/a", title: "Alpha", sourcePaths, createdBy: null, compiledAt: null, summary,
});

describe("groupLabel", () => {
  it("shows a folder group as its folder and any other group by its catalogue name", () => {
    expect(groupLabel("folder:notes/2026", t)).toBe("notes/2026/");
    expect(groupLabel("attention", t)).toBe("wikiIndex.group.attention");
  });
});

describe("wikiRowText", () => {
  const input = { nowMs: 0, locale: "en", t };

  it("names the source file of a page with one source, a count for several, and none when it has none", () => {
    expect(wikiRowText({ ...input, group: "one", row: row(), page: page(["docs/plan.pdf"]) }).detail).toBe("plan.pdf");
    expect(wikiRowText({ ...input, group: "several", row: row(), page: page(["a", "b"]) }).detail).toBe('wikiIndex.row.sources{"count":2}');
    expect(wikiRowText({ ...input, group: "none", row: row(), page: page() }).detail).toBe("wikiIndex.row.noSource");
  });

  it("leads an attention row with its first reason and counts the rest", () => {
    const reasons = [{ kind: "stale" }, { kind: "rule", code: "uncited-fact" }, { kind: "rule", code: "made-up" }] as const;
    const text = wikiRowText({ ...input, group: "attention", row: row({ reasons: [...reasons] }), page: page() });
    expect(text.needsLook).toBe(true);
    expect(text.detail).toBe('wikiIndex.row.moreReasons{"reason":"wikiIndex.reason.stale","count":2}');
    expect(text.label).toContain("report.rule.uncited-fact, made-up");
  });

  it("gives a page nobody needs to look at no attention mark, and its label drops empty parts", () => {
    const text = wikiRowText({ ...input, group: "one", row: row(), page: page(["x/y.md"], "About y") });
    expect(text.needsLook).toBe(false);
    expect(text.label).toBe("Alpha · About y · y.md");
    expect(text.date).toBeNull();
  });
});

describe("itemKey", () => {
  it("keys a row by its page and the others by kind and group, so one page in two groups stays two keys", () => {
    const item = (group: string): WikiIndexItem => ({ type: "row", group, row: row() });
    expect(itemKey(item("attention"))).not.toBe(itemKey(item("one")));
    expect(itemKey({ type: "heading", group: "one", count: 1 })).not.toBe(itemKey({ type: "more", group: "one", count: 1 }));
  });
});

describe("arrivalStep", () => {
  it("orders attention, answers, folders and the rest", () => {
    expect(["attention", "answers", "folder:x", "several"].map((group) => arrivalStep(group as never))).toEqual([0, 1, 2, 3]);
  });
});
