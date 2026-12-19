import { useTranslations } from "use-intl";
import { controlClass } from "@/shared/ui";
import type { HeldAnswerState } from "@/shared/lib/open-vault/use-held-answer";
import type { ConceptMatches } from "../model/use-concept-name-filter";

/**
 * The line under a tree's search field while it holds text, and the tree's one live region: the
 * failure with "Search again", the named wait, then the answered count, or the empty sentence for
 * a screen reader when nothing matched.
 */
export function IndexSearchSlot({
  search,
  countText,
  nothingMatched,
  emptyLabel,
}: {
  search: HeldAnswerState<ConceptMatches>;
  /** The answered count as drawn; `null` where the tree shows none (the realm ledger). */
  countText: string | null;
  nothingMatched: boolean;
  emptyLabel: string;
}) {
  const t = useTranslations("topology.index");
  const failure = search.held?.status === "failed" ? search.held : null;
  // A held answer's count stays until the next one, as its rows do.
  const answered = search.held?.status === "answered";
  return (
    <div className="mb-3 flex shrink-0 flex-col items-start gap-1.5 text-label leading-label text-[color:var(--map-panel-text-secondary)]">
      <p role="status" data-testid="index-filter-status" className="min-h-[var(--leading-label)]">
        {failure ? (
          <span data-testid="index-filter-failed" data-code={failure.code}>{t("searchFailed")}</span>
        ) : search.waitNamed ? (
          <span data-testid="index-filter-pending">{t("searching")}</span>
        ) : !answered ? null : nothingMatched ? (
          <span className="sr-only">{emptyLabel}</span>
        ) : (
          countText
        )}
      </p>
      {failure ? (
        <button
          type="button"
          data-testid="index-filter-again"
          onClick={search.askAgain}
          className={controlClass({ shape: "pill", size: "sm", tone: "secondary" })}
        >
          {t("searchAgain")}
        </button>
      ) : null}
    </div>
  );
}
