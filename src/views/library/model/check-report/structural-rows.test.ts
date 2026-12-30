import { describe, expect, it } from "vitest";

import type { WikiProblemWords } from "@/features/library";

import { collapseStructuralRows, isStructurallyClean, doorPlaces, pageSlug, sentenceShape, sharedRule, type StructuralRow } from "./structural-rows";

function words(overrides: Partial<WikiProblemWords> = {}): WikiProblemWords {
  return {
    code: "uncited-fact",
    sentence: "A fact has no citation.",
    action: "Cite it.",
    where: null,
    targets: [],
    segments: [{ kind: "text", text: "A fact has no citation." }],
    short: false,
    ...overrides,
  } as WikiProblemWords;
}

function row(overrides: Partial<WikiProblemWords> = {}): StructuralRow {
  return { row: {} as StructuralRow["row"], words: words(overrides), places: [] };
}

describe("isStructurallyClean", () => {
  it("does not call a wiki clean while a page is still unread", () => {
    expect(isStructurallyClean({ groups: [], unmeasured: ["wiki/a"] })).toBe(false);
    expect(isStructurallyClean({ groups: [], unmeasured: [] })).toBe(true);
  });
});

describe("collapseStructuralRows", () => {
  it("names every missing line of a page in one row, and keeps two pages apart", () => {
    const t = Object.assign((path: string) => path, { has: () => true, raw: () => "no {field} line" }) as never;
    const missing = (page: string, field: string) => ({ page, code: `missing-field:${field}`, message: "", detail: { key: "missing-field", values: { field } } });
    const rows = collapseStructuralRows([missing("wiki/a.md", "title"), missing("wiki/b.md", "title"), missing("wiki/a.md", "kind")], t, {});
    expect(rows.map(({ row: { page }, words: { sentence } }) => [page, sentence])).toEqual([["wiki/a.md", "no title, kind line"], ["wiki/b.md", "no title line"]]);
  });
});

describe("sentenceShape", () => {
  it("is apart for two sentences that name different pages, and reads every place alike", () => {
    const named = (id: string) =>
      words({ segments: [{ kind: "text", text: "See " }, { kind: "target", target: { kind: "page", id } }] } as never);
    expect(sentenceShape(named("wiki/a"))).not.toBe(sentenceShape(named("wiki/b")));
    expect(sentenceShape(named("wiki/a"))).toBe(sentenceShape(named("wiki/a")));
    expect(sentenceShape(words({ segments: [{ kind: "text", text: "x" }, { kind: "where" }] } as never))).toBe("tx␟w");
  });
});

describe("sharedRule", () => {
  it("has no rule for no rows", () => {
    expect(sharedRule([])).toEqual({ sentence: null, action: null });
  });

  it("shares the sentence and the action when every row reads alike", () => {
    const rows = [row(), row()];
    expect(sharedRule(rows)).toEqual({ sentence: rows[0], action: "Cite it." });
  });

  it("keeps each row's sentence when a place differs, but still shares one action", () => {
    const rows = [row({ where: { label: "Facts" } as never }), row({ where: { label: "Summary" } as never })];
    expect(sharedRule(rows)).toEqual({ sentence: null, action: "Cite it." });
  });

  it("prints no shared action when one code carries two repairs", () => {
    expect(sharedRule([row(), row({ action: "Add the file." })]).action).toBeNull();
    expect(sharedRule([row({ action: null }), row({ action: null })]).action).toBeNull();
  });
});

describe("doorPlaces", () => {
  const said = (where: object) => ({ words: { segments: [{ kind: "where", where }] }, places: [where] }) as never;
  it("adds the line only where the sentence names the section alone", () => {
    expect(doorPlaces(said({ label: "Facts", lineLabel: "line 12", line: 12 }))).toEqual(["line 12"]);
    expect(doorPlaces(said({ label: "line 12", line: 12 }))).toEqual([]);
  });
});

describe("page names", () => {
  it("drops the extension for the reader's slug", () => {
    expect(pageSlug("wiki/answers/x.md")).toBe("wiki/answers/x");
  });
});
