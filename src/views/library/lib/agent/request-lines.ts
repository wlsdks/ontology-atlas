import type { useTranslations } from "use-intl";

import type { LibrarySourceRow } from "@/entities/docs-vault";
import type { AnswerObservation } from "@/features/library";
import { citedFileName } from "@/shared/lib/library/citation-words";

type LibraryT = ReturnType<typeof useTranslations<"library">>;

/** What the conversation shows for a request to write pages from `batch`. */
export function compileLine(batch: readonly LibrarySourceRow[], t: LibraryT): string {
  const changed = batch.length > 0 && batch.every((row) => row.state === "stale");
  return t(changed ? "request.rewrite" : "request.write", { count: batch.length });
}

/** What it shows for a request to write a saved answer again: the files that made it due, or its question. */
export function answerRefreshLine(question: string, observation: AnswerObservation | null, t: LibraryT): string {
  for (const [files, one, many] of [
    [observation?.added ?? [], "request.answerNew", "request.answerNewMany"],
    [observation?.changed ?? [], "request.answerChanged", "request.answerChangedMany"],
  ] as const) {
    if (files.length === 1) return t(one, { name: citedFileName(files[0]!, []) });
    if (files.length > 1) return t(many, { count: files.length });
  }
  return t("request.answer", { question });
}
