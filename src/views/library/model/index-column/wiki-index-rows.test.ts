import { describe, expect, it } from "vitest";

import type { LibraryWikiPage } from "@/entities/docs-vault";
import type { WikiRow } from "@/shared/lib/open-vault/library-protocol";
import type { WikiIndexItem } from "../../lib/wiki/wiki-index";
import { itemKey, wikiRowText } from "./wiki-index-rows";

const t = Object.assign(
  (key: string, values?: Record<string, unknown>) => (values ? `${key}${JSON.stringify(values)}` : key),
  { has: (key: string) => key === "report.rule.uncited-fact" },
) as unknown as Parameters<typeof wikiRowText>[0]["t"];

function row(overrides: Partial<WikiRow> = {}): WikiRow {
  return { slug: "wiki/a", title: "Alpha", writtenAtMs: null, group: "documents", reasons: [], ...overrides };
}

const page = (sourcePaths: string[] = [], summary?: string): LibraryWikiPage => ({
  slug: "wiki/a", title: "Alpha", sourcePaths, createdBy: null, compiledAt: null, summary,
});

describe("wikiRowText", () => {
  const input = { hasNewAnswer: false, nowMs: 0, locale: "en", t };

  it("names the sources of a page, and says so when it has none", () => {
    expect(wikiRowText({ ...input, row: row(), page: page(["docs/plan.pdf"]) }).detail).toBe("plan.pdf");
    expect(wikiRowText({ ...input, row: row(), page: page(["docs/a.md", "b.md"]) }).detail).toBe("a.md, b.md");
    expect(wikiRowText({ ...input, row: row(), page: page() }).detail).toBe("wikiIndex.row.noSource");
  });

  it("says the first reason to look at a page, and every one in its label", () => {
    const reasons = [{ kind: "stale" }, { kind: "rule", code: "uncited-fact" }, { kind: "rule", code: "made-up" }] as const;
    const text = wikiRowText({ ...input, row: row({ reasons: [...reasons] }), page: page() });
    expect(text.needsLook).toBe(true);
    expect(text.detail).toBe("wikiIndex.reason.stale");
    expect(text.label).toContain("report.rule.uncited-fact, made-up");
  });

  it("says a new answer waits before anything else about the page", () => {
    const text = wikiRowText({ ...input, hasNewAnswer: true, row: row({ reasons: [{ kind: "stale" }] }), page: page(["docs/plan.pdf"]) });
    expect(text.detail).toBe("answers.band.arrived");
    expect(text.label).toContain("wikiIndex.reason.stale");
  });

  it("gives a page nobody needs to look at no attention mark, and its label drops empty parts", () => {
    const text = wikiRowText({ ...input, row: row(), page: page(["x/y.md"], "About y") });
    expect(text.needsLook).toBe(false);
    expect(text.label).toBe("Alpha · About y · y.md");
    expect(text.date).toBeNull();
  });
});

describe("itemKey", () => {
  it("keys a row by its page and the others by kind and group", () => {
    const item: WikiIndexItem = { type: "row", group: "documents", row: row() };
    expect(itemKey(item)).toContain("wiki/a");
    expect(itemKey({ type: "heading", group: "documents", count: 1 })).not.toBe(itemKey({ type: "more", group: "documents", count: 1 }));
  });
});
