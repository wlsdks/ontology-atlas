import { describe, expect, it } from "vitest";

import { whereAnswerStands, type AnswerPlace } from "./use-answer-place";

const nothing = { isReportRunning: false, isReportShown: false, rewriting: null, rewrites: new Map(), knownSlugs: new Set<string>() };
const report: AnswerPlace = { kind: "report", request: "Summarize", saved: null };
const answer: AnswerPlace = { kind: "answer", request: "Write again", about: "wiki/answers/old", saved: null };

describe("where an answer the conversation shortens can be read", () => {
  it("is the desk while a report is written and drawn, and only the conversation once the desk lets it go", () => {
    expect(whereAnswerStands(report, { ...nothing, isReportRunning: true })).toEqual({ page: null });
    expect(whereAnswerStands(report, { ...nothing, isReportShown: true })).toEqual({ page: null });
    expect(whereAnswerStands(report, nothing), "cut off, or its search was changed").toBeNull();
  });

  it("is the page a report was saved as, until that page is gone", () => {
    const saved = { ...report, saved: "wiki/answers/kept" };
    expect(whereAnswerStands(saved, { ...nothing, knownSlugs: new Set(["wiki/answers/kept"]) })).toEqual({ page: "wiki/answers/kept" });
    expect(whereAnswerStands(saved, nothing)).toBeNull();
  });

  it("is the saved answer's page while its new one is written or waits, then the page it became", () => {
    expect(whereAnswerStands(answer, { ...nothing, rewriting: { slug: "wiki/answers/old" } })).toEqual({ page: "wiki/answers/old" });
    expect(whereAnswerStands(answer, { ...nothing, rewrites: new Map([["wiki/answers/old", { phase: "ready" as const }]]) })).toEqual({ page: "wiki/answers/old" });
    expect(whereAnswerStands(answer, { ...nothing, rewrites: new Map([["wiki/answers/old", { phase: "failed" as const }]]) }), "a refused draft is only in the conversation").toBeNull();
    expect(whereAnswerStands({ ...answer, saved: "wiki/answers/new" }, { ...nothing, knownSlugs: new Set(["wiki/answers/new"]) })).toEqual({ page: "wiki/answers/new" });
  });
});
