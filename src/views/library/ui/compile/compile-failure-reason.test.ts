import { createTranslator, type useTranslations } from "use-intl";
import { describe, expect, it } from "vitest";

import en from "../../../../../messages/en.json";
import ko from "../../../../../messages/ko.json";
import { failureCopy } from "@/shared/lib/failures/failure-code";
import { compileFailureReason } from "./compile-failure-reason";

describe("compileFailureReason", () => {
  it.each([
    ["en", en],
    ["ko", ko],
  ] as const)("says a request over the limit in %s, without the byte figure", (locale, messages) => {
    const t = createTranslator({ locale, messages, namespace: "library" }) as unknown as ReturnType<typeof useTranslations<"library">>;
    const catalogue: Record<string, string> = messages.failures;
    const read = (error: unknown, fallback: string) => failureCopy(error, fallback, (code) => catalogue[code]);
    const reason = compileFailureReason({ kind: "thrown", during: "turn", error: "request-too-large: 262144" }, read, t);
    expect(reason).toBe(catalogue["request-too-large"]);
    expect(reason).not.toContain("262144");
    expect(compileFailureReason({ kind: "thrown", during: "turn", error: "request-invalid" }, read, t)).toBe(t("localCompile.failure.failed"));
  });
});
