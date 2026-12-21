import type { useTranslations } from "use-intl";

import type { LocalCompileSession } from "@/features/vault-agent";
import type { FailureReading } from "@/shared/lib/failures/failure-code";

/** Why the local Compile stopped, in the reader's words: a coded failure's own sentence, else the card's. */
export function compileFailureReason(
  failure: LocalCompileSession["failure"],
  read: (error: unknown, fallback: string) => FailureReading,
  t: ReturnType<typeof useTranslations<"library">>,
): string {
  if (failure === null || (failure.kind === "thrown" && failure.during === "turn")) {
    return read(failure?.error, t("localCompile.failure.failed")).sentence;
  }
  if (failure.kind === "thrown") return read(failure.error, t("localCompile.failure.write")).sentence;
  if (failure.kind === "page-changed") return t("localCompile.failure.page-changed", { paths: failure.paths.join(", ") });
  return t(`localCompile.failure.${failure.code}`);
}
