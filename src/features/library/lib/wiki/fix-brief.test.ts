import { describe, expect, it } from "vitest";

import { buildFixBrief } from "./fix-brief";

describe("buildFixBrief", () => {
  const finding = { code: "disagreement" as const, pages: ["wiki/charter", "wiki/risk-register"], summary: "Budget 240,000 vs 210,000." };

  it("names the pages and carries the finding's summary", () => {
    const brief = buildFixBrief({ finding, locale: "en", vaultRoot: "/v/atlas" });
    expect(brief).toContain("`wiki/charter.md`, `wiki/risk-register.md`");
    expect(brief).toContain("Touch no file outside those pages.");
    expect(brief).toContain("Budget 240,000 vs 210,000.");
  });

  it("gives the link form in the screen's language", () => {
    const brief = buildFixBrief({ finding: { code: "missing-link", pages: ["wiki/a", "wiki/b"], summary: "같은 자료" }, locale: "ko", vaultRoot: "/v" });
    expect(brief).toContain("[[wiki/<슬러그>]]");
  });
});
