import { describe, expect, it } from "vitest";

import { buildFixBrief } from "./fix-brief";

describe("buildFixBrief", () => {
  const finding = { code: "disagreement" as const, pages: ["wiki/charter", "wiki/risk-register"], summary: "Budget 240,000 vs 210,000." };

  it("names the pages and carries the finding's summary", () => {
    const brief = buildFixBrief({ findings: [finding], locale: "en", vaultRoot: "/v/atlas", hasTemplate: true });
    expect(brief).toContain("`wiki/charter.md`, `wiki/risk-register.md`");
    expect(brief).toContain("Touch no file outside those pages.");
    expect(brief).toContain("Budget 240,000 vs 210,000.");
  });

  it("gives the link form in the screen's language", () => {
    const brief = buildFixBrief({ findings: [{ code: "missing-link", pages: ["wiki/a", "wiki/b"], summary: "같은 주제" }], locale: "ko", vaultRoot: "/v", hasTemplate: true });
    expect(brief).toContain("[[wiki/<슬러그>]]");
  });

  it("mends several findings of one kind in one turn, with only that kind's rule", () => {
    const link = (a: string, b: string) => ({ code: "missing-link" as const, pages: [a, b], summary: `${a} and ${b}` });
    const brief = buildFixBrief({ findings: [link("wiki/a", "wiki/b"), link("wiki/b", "wiki/c")], locale: "en", vaultRoot: "/v", hasTemplate: true });
    expect(brief).toContain("Pages to fix: `wiki/a.md`, `wiki/b.md`, `wiki/c.md`");
    expect(brief).toContain("- `wiki/a.md` ↔ `wiki/b.md`:");
    expect(brief).toContain("- `wiki/b.md` ↔ `wiki/c.md`:");
    expect(brief).toContain("change nothing else");
    expect(brief).not.toContain("For a disagreement");
  });

  it.each(["en", "ko"])("%s keeps saved answers as they are, and names no template the folder lacks", (locale) => {
    const brief = buildFixBrief({ findings: [finding], locale, vaultRoot: "/v", hasTemplate: false });
    expect(brief).toContain(locale === "ko" ? "`wiki/answers/` 아래 문서는 저장한 답이라 절대 고치지 마" : "Pages under `wiki/answers/` are saved answers: never edit one");
    expect(brief).not.toContain("_template");
    expect(brief).toContain("`## Not in sources`");
  });
});
