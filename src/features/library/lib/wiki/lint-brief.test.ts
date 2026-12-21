import { describe, expect, it } from "vitest";

import { buildLintBrief, dropCandidatesWithNodes, isMapKind, parseLintCandidates, parseLintCounts, parseLintFindings } from "./lint-brief";

const PAGES = [
  { slug: "wiki/plan", title: "Plan", sourcePaths: ["sources/plan.pdf"], createdBy: "agent:claude", compiledAt: null },
  { slug: "wiki/runbook", title: "Runbook", sourcePaths: [], createdBy: "human", compiledAt: null },
];
const VAULT_ROOT = "/Users/probe/Ontology Atlas/launch";

describe("the Lint brief reports and never writes", () => {
  for (const locale of ["en", "ko"]) {
    const brief = buildLintBrief({ pages: PAGES, locale, vaultRoot: VAULT_ROOT });

    it(`${locale}: names the folder, lists the pages, and keeps sources closed`, () => {
      expect(brief).toContain(VAULT_ROOT);
      expect(brief).toContain("- wiki/plan.md — Plan — sources/plan.pdf");
      expect(brief).toContain("- wiki/runbook.md — Runbook");
      expect(brief).toContain("sources/");
    });

    it(`${locale}: asks for the four categories in order`, () => {
      const first = brief.indexOf("1.");
      const fourth = brief.indexOf("4.");
      expect(first).toBeGreaterThan(-1);
      expect(fourth).toBeGreaterThan(first);
    });
  }

  /* The line before the folder anchor is the only one a person sees unfolded. */
  for (const locale of ["en", "ko"]) {
    it(`${locale}: keeps the anchor the conversation folds on below the opening line`, () => {
      const lines = buildLintBrief({ pages: PAGES, locale, vaultRoot: VAULT_ROOT }).split("\n");
      const anchor = lines.findIndex((line) => line.startsWith(locale === "ko" ? "폴더: " : "Folder: "));
      expect(anchor).toBeGreaterThan(0);
    });
  }
});

describe("the Lint brief hands over what the script already found", () => {
  it("lists each finding by page and code", () => {
    const findings = new Map([
      ["wiki/plan", [{ code: "orphan-page", message: "No other page links here." }]],
      ["wiki/runbook", [{ code: "uncited-fact", message: "Every bullet under Facts ends in a citation.", line: 12 }]],
    ]);
    const brief = buildLintBrief({ pages: PAGES, locale: "en", vaultRoot: VAULT_ROOT, findings });
    expect(brief).toContain("Already found by the script");
    expect(brief).toContain("- wiki/plan.md — orphan-page — No other page links here.");
    expect(brief).toContain("- wiki/runbook.md — uncited-fact:12 —");
  });

  it("says nothing about the script when there is nothing to hand over", () => {
    const brief = buildLintBrief({ pages: PAGES, locale: "en", vaultRoot: VAULT_ROOT, findings: new Map() });
    expect(brief).not.toContain("Already found");
  });
});

describe("the report's last block is what a program reads", () => {
  it("asks for the block in both locales", () => {
    for (const locale of ["en", "ko"]) {
      const brief = buildLintBrief({ pages: PAGES, locale, vaultRoot: VAULT_ROOT });
      expect(brief).toContain('"nodeCandidates"');
      expect(brief).toContain("person|organisation|other");
    }
  });

  it("asks for the counts in the same block, in both locales", () => {
    for (const locale of ["en", "ko"] as const) {
      const brief = buildLintBrief({ pages: PAGES, locale, vaultRoot: VAULT_ROOT });
      expect(brief).toContain('"counts":{"disagreement":0,"superseded":0,"missingLink":0,"nameWithoutPage":0,"uncertain":0}');
    }
  });

  it("reads the counts from the block and refuses a set with a missing or non-integer figure", () => {
    const block = (counts: string) => "prose\n```json\n{\"counts\":" + counts + ",\"nodeCandidates\":[]}\n```";
    expect(parseLintCounts(block('{"disagreement":0,"superseded":2,"missingLink":1,"nameWithoutPage":5,"uncertain":4}'))).toEqual({
      disagreement: 0, superseded: 2, missingLink: 1, nameWithoutPage: 5, uncertain: 4,
    });
    expect(parseLintCounts(block('{"disagreement":0,"superseded":2}'))).toBeNull();
    expect(parseLintCounts(block('{"disagreement":"none","superseded":2,"missingLink":1,"nameWithoutPage":5,"uncertain":4}'))).toBeNull();
    expect(parseLintCounts("```json\n{\"nodeCandidates\":[]}\n```")).toBeNull();
    expect(parseLintCounts(null)).toBeNull();
  });

  it("asks for findings in the block and reads them back, dropping a malformed entry", () => {
    for (const locale of ["en", "ko"] as const) {
      expect(buildLintBrief({ pages: PAGES, locale, vaultRoot: VAULT_ROOT })).toContain('"findings":[{"code":"disagreement|superseded|missing-link"');
    }
    const text = "…\n```json\n" + JSON.stringify({
      counts: { disagreement: 1, superseded: 0, missingLink: 1, nameWithoutPage: 0, uncertain: 0 },
      findings: [
        { code: "disagreement", pages: ["wiki/a.md", "wiki/b"], summary: " Budget 240,000 vs 210,000 " },
        { code: "missing-link", pages: ["wiki/a"], summary: "Same source, no link" },
        { code: "typo", pages: ["wiki/a"], summary: "not a code" },
        { code: "superseded", pages: [], summary: "no pages" },
      ],
      nodeCandidates: [],
    }) + "\n```";
    expect(parseLintFindings(text)).toEqual([
      { code: "disagreement", pages: ["wiki/a", "wiki/b"], summary: "Budget 240,000 vs 210,000" },
      { code: "missing-link", pages: ["wiki/a"], summary: "Same source, no link" },
    ]);
    expect(parseLintFindings("no block")).toEqual([]);
  });

  it("reads candidates from the last fenced json block and normalises them", () => {
    const text = [
      "### 4. Concept without a page",
      "- Teodor Vasquez — three pages",
      "",
      "```json",
      '{"nodeCandidates":[{"name":" Teodor Vasquez ","kind":"person","pages":["wiki/plan.md","wiki/minutes"],"why":"named on three pages"},{"name":"Export Worker","kind":"element","pages":["wiki/arch"]},{"name":""}]}',
      "```",
    ].join("\n");
    expect(parseLintCandidates(text)).toEqual([
      { name: "Teodor Vasquez", kind: "person", pages: ["wiki/plan", "wiki/minutes"], why: "named on three pages" },
      { name: "Export Worker", kind: "element", pages: ["wiki/arch"], why: "" },
    ]);
  });

  it("yields nothing for prose, a malformed block, or no block — never a guess", () => {
    expect(parseLintCandidates("Concept without a page: Teodor Vasquez")).toEqual([]);
    expect(parseLintCandidates("```json\n{\"nodeCandidates\": [oops]}\n```")).toEqual([]);
    expect(parseLintCandidates(null)).toEqual([]);
    expect(parseLintCandidates("```json\n{\"nodeCandidates\":[]}\n```")).toEqual([]);
  });
});

describe("only what the code builds may become a node", () => {
  it("admits domain, capability and element and refuses person, organisation and other", () => {
    expect(["domain", "capability", "element"].every((k) => isMapKind(k as never))).toBe(true);
    expect(["person", "organisation", "other"].some((k) => isMapKind(k as never))).toBe(false);
  });
});

describe("dropCandidatesWithNodes", () => {
  it("retires a candidate once a node outside wiki/ carries its name", () => {
    const candidates = [
      { name: "Timber sash frames", kind: "element" as const, pages: ["wiki/a"], why: "" },
      { name: "Platform lift", kind: "element" as const, pages: ["wiki/a"], why: "" },
    ];
    const docs = [
      { slug: "elements/timber-sash-frames", frontmatter: { kind: "element", title: "timber sash frames" } },
      { slug: "wiki/platform-lift", frontmatter: { title: "Platform lift" } },
    ];
    expect(dropCandidatesWithNodes(candidates, docs).map((c) => c.name)).toEqual(["Platform lift"]);
  });
});
