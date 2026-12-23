import { describe, expect, it } from "vitest";

import { describeLintTurn, type LintFinding, type LintNodeCandidate } from "@/features/library";

import { CANDIDATE_FOLD, emptyLedgerLede, foldCandidates, groupFindings, logWhen, orderCandidates } from "./semantic-ledger";

const finding = (code: LintFinding["code"]) => ({ code, pages: ["wiki/a"], summary: code }) as LintFinding;
const candidate = (name: string, kind: string) => ({ name, kind, pages: [], why: "" }) as unknown as LintNodeCandidate;

describe("groupFindings", () => {
  it("orders kinds as the report does and leaves out kinds with no finding", () => {
    const groups = groupFindings([finding("missing-link"), finding("disagreement"), finding("missing-link")]);
    expect(groups.map((group) => [group.code, group.rows.length])).toEqual([
      ["disagreement", 1],
      ["missing-link", 2],
    ]);
  });
});

describe("candidates", () => {
  const ordered = orderCandidates([
    candidate("one", "term"),
    candidate("two", "capability"),
    candidate("three", "term"),
    candidate("four", "capability"),
  ]);

  it("puts the map kinds first and keeps each side's order", () => {
    expect(ordered.map((entry) => entry.name)).toEqual(["two", "four", "one", "three"]);
  });

  it("folds names past the limit behind a count and shows all once open", () => {
    const many = Array.from({ length: CANDIDATE_FOLD + 3 }, (_, index) => candidate(String(index), "capability"));
    expect(foldCandidates(many, false)).toEqual({ shown: many.slice(0, CANDIDATE_FOLD), folded: 3 });
    expect(foldCandidates(many, true)).toEqual({ shown: many, folded: 0 });
  });
});

describe("emptyLedgerLede", () => {
  /** What the app wrote into the wiki log for a check that ended with `answer`. */
  const logged = (answer: string) => ({ summary: describeLintTurn(answer) });
  const counts = (superseded: number) =>
    logged(`\`\`\`json\n{"counts":{"disagreement":0,"superseded":${superseded},"missingLink":0,"nameWithoutPage":0,"uncertain":0}}\n\`\`\``);

  it("calls the wiki clean only when the last check stated every count as zero", () => {
    expect(emptyLedgerLede(undefined, counts(0))).toBe("report.clean");
    expect(emptyLedgerLede(undefined, counts(2))).toBe("report.gone");
    expect(emptyLedgerLede(undefined, logged("Everything looks fine to me."))).toBe("report.gone");
    expect(emptyLedgerLede(undefined, logged("- Disagreement: 0\n- Superseded claim: 0"))).toBe("report.gone");
  });

  it("says that a check was stopped, and that none ever ran", () => {
    expect(emptyLedgerLede("stopped", counts(0))).toBe("check.stopped");
    expect(emptyLedgerLede(undefined, null)).toBe("report.emptyLede");
  });
});

describe("logWhen", () => {
  it("returns the raw stamp when it does not parse", () => {
    expect(logWhen("not a date")).toBe("not a date");
  });

  it("formats a parsable stamp", () => {
    expect(logWhen("2026-03-02T10:00:00Z")).not.toBe("2026-03-02T10:00:00Z");
  });
});
