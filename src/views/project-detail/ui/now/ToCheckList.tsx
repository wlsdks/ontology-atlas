import { useTranslations } from "use-intl";
import { Check, ListChecks } from "lucide-react";
import { useUntoldPhrase, type MapEvidenceAvailability } from "@/features/vault-ontology";
import { Link } from "@/shared/ui/routing/link";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import type { ProjectToCheck } from "../../model/project-to-check";

const ROW_CLASS = "flex min-h-11 min-w-0 items-center gap-2.5 rounded-card border border-[color:var(--color-border-soft)] px-3 py-2";

/** Why the comparison found nothing without having been made; only `measured` earns the tick. */
const NOT_COMPARED = {
  measured: null,
  reading: "toCheckReading",
  "app-only": "toCheckEvidenceNeedsFolder",
  unreadable: "toCheckEvidenceUnreadable",
  "no-paths": "toCheckEvidenceNoPaths",
} as const satisfies Record<MapEvidenceAvailability, string | null>;

/**
 * What to review in this project, as one row to Review, where every row is listed with its document
 * and its place on the map. Review lists the whole folder, so a project that is a part of it says both.
 * What could not be compared leads there too, where Review says why.
 */
export function ToCheckList({ toCheck, availability, busy }: {
  toCheck: ProjectToCheck;
  availability: MapEvidenceAvailability;
  /** The Git walk or the review read is still running. */
  busy: boolean;
}) {
  const t = useTranslations("projectPages.detail");
  const untoldPhrase = useUntoldPhrase();
  const count = toCheck.reviewIds.size;
  const untold = toCheck.untold > 0 ? untoldPhrase(toCheck.untold) : null;
  const total = toCheck.folderReviewCount;
  const notCompared = NOT_COMPARED[availability];

  return (
    <section data-testid="project-detail-drift" aria-label={t("toCheckHeading")} aria-busy={busy} className="min-w-0">
      {busy ? (
        <p data-testid="project-detail-to-check-reading" className={`${ROW_CLASS} text-label leading-label text-[color:var(--color-text-tertiary)]`}>
          {t("toCheckReading")}
        </p>
      ) : count === 0 && untold === null && notCompared !== null ? (
        <p data-testid="project-detail-to-check-unknown" className={`${ROW_CLASS} text-label leading-label text-[color:var(--color-text-secondary)]`}>
          {t(notCompared)}
        </p>
      ) : count === 0 && untold === null ? (
        <div data-testid="project-detail-to-check-empty" className={ROW_CLASS}>
          <Check size={ICON_SIZE.sm} aria-hidden className="shrink-0 text-[color:var(--color-text-tertiary)]" />
          <span className="text-body leading-body text-[color:var(--color-text-secondary)]">{t("toCheckNone")}</span>
        </div>
      ) : (
        <Link
          to="/$locale/changes/"
          data-testid="project-detail-to-check-link"
          data-to-check-count={count}
          className={`${ROW_CLASS} text-body leading-body tabular-nums text-[color:var(--color-text-primary)] transition-colors hover:bg-[color:var(--color-overlay-2)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]`}
        >
          <ListChecks size={ICON_SIZE.sm} aria-hidden className="shrink-0 text-[color:var(--color-text-tertiary)]" />
          <span className="flex min-w-0 flex-col">
            {count > 0 ? <span className="truncate">{total > count ? t("toCheckLinkPart", { count, total }) : t("toCheckLink", { count })}</span> : null}
            {untold !== null ? <span className={count > 0 ? "truncate text-label leading-label text-[color:var(--color-text-tertiary)]" : "truncate"}>{untold}</span> : null}
          </span>
        </Link>
      )}
    </section>
  );
}
