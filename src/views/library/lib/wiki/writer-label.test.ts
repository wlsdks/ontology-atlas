import { createTranslator } from "use-intl";
import { describe, expect, it } from "vitest";

import en from "../../../../../messages/en.json";
import ko from "../../../../../messages/ko.json";
import { writtenBy, type LibraryLabelT } from "./writer-label";

const inKorean = createTranslator({ locale: "ko", messages: ko, namespace: "library" }) as unknown as LibraryLabelT;
const inEnglish = createTranslator({ locale: "en", messages: en, namespace: "library" }) as unknown as LibraryLabelT;

describe("who wrote a page and how far it is", () => {
  it("is one phrase, by the tool's own name", () => {
    expect(writtenBy("agent:claude-acp", "draft", inKorean)).toBe("Claude가 쓴 초안");
    expect(writtenBy("agent:claude-acp", "draft", inEnglish)).toBe("Draft by Claude");
    expect(writtenBy("agent:codex", "reviewed", inEnglish)).toBe("Written by Codex, reviewed");
    expect(writtenBy("agent:other-tool", "draft", inEnglish)).toBe("Draft by other-tool");
    expect(writtenBy("model:llama3.1", "draft", inEnglish)).toBe("Draft by llama3.1");
    expect(writtenBy("round:밤 정리", "draft", inKorean)).toBe("밤 정리가 쓴 초안");
    expect(writtenBy("human", "draft", inKorean)).toBe("사람이 쓴 초안");
  });

  it("names an unknown writer as written, and says when none is recorded", () => {
    expect(writtenBy("team-b", "archived", inEnglish)).toBe("Written by team-b");
    expect(writtenBy("team-b", undefined, inEnglish)).toBe("Written by team-b");
    expect(writtenBy(undefined, "draft", inEnglish)).toBe("Draft, writer not recorded");
  });
});
