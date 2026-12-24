import type { useTranslations } from "use-intl";

import type { LocalCompileSession } from "@/features/vault-agent";
import { parseNativeError } from "@/shared/lib/desktop-shell/native-error";
import type { FailureReading } from "@/shared/lib/failures/failure-code";

type ReadFailure = (error: unknown, fallback: string) => FailureReading;

/** The sentence of a failed turn whose detail is Atlas's own code; null when the detail is the model runner's words. */
export function codedTurnFailure(failure: LocalCompileSession["failure"], read: ReadFailure): string | null {
  if (failure?.kind !== "turn" || failure.code !== "failed" || failure.detail === null) return null;
  const { code } = parseNativeError(failure.detail);
  if (code === null) return null;
  const known = read(failure.detail, "");
  return known.code === code ? known.sentence : null;
}

/** Why the local Compile stopped, in the reader's words: a coded failure's own sentence, else the card's. */
export function compileFailureReason(
  failure: LocalCompileSession["failure"],
  read: ReadFailure,
  t: ReturnType<typeof useTranslations<"library">>,
): string {
  if (failure === null || (failure.kind === "thrown" && failure.during === "turn")) {
    return read(failure?.error, t("localCompile.failure.failed")).sentence;
  }
  if (failure.kind === "thrown") return read(failure.error, t("localCompile.failure.write")).sentence;
  if (failure.kind === "page-changed") return t("localCompile.failure.page-changed", { paths: failure.paths.join(", ") });
  return codedTurnFailure(failure, read) ?? t(`localCompile.failure.${failure.code}`);
}
