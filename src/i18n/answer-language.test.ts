import { describe, expect, it } from "vitest";

import { answerLanguageName, answerLanguageSentence, withAnswerLanguage } from "@/i18n/answer-language";

describe("answer language", () => {
  it("names each locale from its html language", () => {
    expect(answerLanguageName("en")).toBe("English");
    expect(answerLanguageName("ko")).toBe("Korean");
    expect(answerLanguageName("ja")).toBe("Japanese");
    expect(answerLanguageName("zh")).toBe("Simplified Chinese");
  });

  it("leaves en and ko text untouched and appends the sentence for every other locale", () => {
    expect(withAnswerLanguage("brief", "en")).toBe("brief");
    expect(withAnswerLanguage("brief", "ko")).toBe("brief");
    expect(withAnswerLanguage("brief", "zh")).toBe(`brief\n\n${answerLanguageSentence("zh")}`);
    expect(answerLanguageSentence("zh")).toMatch(/^Answer in Simplified Chinese/);
    expect(answerLanguageSentence("ja")).toMatch(/^Answer in Japanese/);
  });
});
