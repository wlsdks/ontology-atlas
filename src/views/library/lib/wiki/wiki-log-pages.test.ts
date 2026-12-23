import { describe, expect, it } from "vitest";

import { pagesOfLogSummary } from "./wiki-log-pages";

describe("pagesOfLogSummary", () => {
  it("reads the new and the revised pages of a run", () => {
    expect(pagesOfLogSummary("sources/a.md, sources/b.md → a, b (new), answers/c, d (revised)")).toEqual({
      created: ["wiki/a", "wiki/b"], revised: ["wiki/answers/c", "wiki/d"],
    });
  });

  it("reads a mark after each page, and a fix that names no source", () => {
    expect(pagesOfLogSummary("Weekly → a (revised), b (revised)")).toEqual({ created: [], revised: ["wiki/a", "wiki/b"] });
    expect(pagesOfLogSummary("→ a (revised)")).toEqual({ created: [], revised: ["wiki/a"] });
  });

  it("names no page for a check or a run that changed nothing", () => {
    expect(pagesOfLogSummary("disagreement 0 · superseded 1")).toBeNull();
    expect(pagesOfLogSummary("sources/a.md → no page changed")).toBeNull();
  });
});
