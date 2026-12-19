import { useTranslations } from "use-intl";
import { Check, ListChecks } from "lucide-react";
import type { MapEvidenceAvailability } from "@/features/vault-ontology";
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

/** The reasons Changes lists; a missing definition is a gap in the document, not a recheck. */
const HUB_REASONS = new Set(["raised", "changed-since-review", "stale", "unverifiable"]);

/**
 * What to recheck in this project, as one row to Changes, where every row is listed with its
 * document and its place on the map; the count is the project's own concepts.
 */
export function ToCheckList({ toCheck, availability, busy }: {
  toCheck: ProjectToCheck;
  availability: MapEvidenceAvailability;
  /** The Git walk or the review read is still running. */
  busy: boolean;
}) {
  const t = useTranslations("projectPages.detail");
  const count = new Set(toCheck.rows.filter((row) => HUB_REASONS.has(row.reason)).map((row) => row.nodeId)).size;
  const notCompared = NOT_COMPARED[availability];

  return (
    <section data-testid="project-detail-drift" aria-label={t("toCheckHeading")} aria-busy={busy} className="min-w-0">
      {busy ? (
        <p data-testid="project-detail-to-check-reading" className={`${ROW_CLASS} text-label leading-label text-[color:var(--color-text-tertiary)]`}>
          {t("toCheckReading")}
        </p>
      ) : count === 0 && notCompared !== null ? (
        <p data-testid="project-detail-to-check-unknown" className={`${ROW_CLASS} text-label leading-label text-[color:var(--color-text-secondary)]`}>
          {t(notCompared)}
        </p>
      ) : count === 0 ? (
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
          <span className="min-w-0 truncate">{t("toCheckLink", { count })}</span>
        </Link>
      )}
    </section>
  );
}
