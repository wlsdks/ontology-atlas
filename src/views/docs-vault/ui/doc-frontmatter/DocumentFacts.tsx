import { useTranslations } from "use-intl";

import type { VaultDoc } from "@/entities/docs-vault";
import { useDocumentDetail } from "@/features/document-detail";
import { READING_TIME_MIN_WORDS, estimateReadingMinutes } from "../reading-minutes";

/** What is known of the file itself: its length, how often Git saw it change, its tags. */
export function DocumentFacts({ doc }: { doc: VaultDoc }) {
  const t = useTranslations("vaultWidgets.parts.meta");
  const wordCount = useDocumentDetail(doc)?.wordCount;
  if (wordCount === undefined && !doc.revision && doc.tags.length === 0) return null;
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 font-sans text-body leading-body text-[color:var(--color-text-tertiary)] tabular-nums">
      {wordCount !== undefined ? <span data-testid="doc-word-count">{t("wordsUnit", { count: wordCount })}</span> : null}
      {wordCount !== undefined && wordCount >= READING_TIME_MIN_WORDS ? <span>{t("readingMinutes", { minutes: estimateReadingMinutes(wordCount) })}</span> : null}
      {doc.revision ? <span data-testid="doc-revision" title={t("revisionTitle", { count: doc.revision })}>{t("revisionLabel", { count: doc.revision })}</span> : null}
      {doc.tags.length > 0 ? <span className="font-mono">{doc.tags.map((tag) => `#${tag}`).join(" ")}</span> : null}
    </div>
  );
}
