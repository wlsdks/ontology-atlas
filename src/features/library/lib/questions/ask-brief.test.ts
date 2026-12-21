import { describe, expect, it } from "vitest";

import { buildAskBrief } from "./ask-brief";

describe("buildAskBrief", () => {
  const base = { selection: "  The budget  becomes 221,400. ", pageSlug: "wiki/change-request", vaultRoot: "/v/atlas", locale: "en" as const };

  it("carries the passage, the page, and the citation form and tool the answer is filed with", () => {
    const brief = buildAskBrief({ ...base, question: "evidence" });
    expect(brief).toContain("> The budget becomes 221,400.");
    expect(brief).toContain("`wiki/change-request.md`");
    // The answer can be filed as a page, so the brief names the one citation form that counts.
    expect(brief).toContain("`[[src:sources/<file>#p<page>]]`");
    expect(brief).toContain("`read_source` tool");
  });

  it("uses the person's own words for a custom question, in the screen's language", () => {
    const brief = buildAskBrief({ ...base, locale: "ko", question: "custom", customQuestion: "이 숫자 맞아?" });
    expect(brief).toContain("이 숫자 맞아?");
    expect(brief).toContain("`[[src:sources/<파일>#p<쪽>]]`");
  });
});
