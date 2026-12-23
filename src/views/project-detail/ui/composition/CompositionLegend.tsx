import { Fragment, type ReactNode } from "react";
import { useTranslations } from "use-intl";
import { topologyFocusAddress } from "@/entities/project";
import { OntologyMapKindGlyph } from "@/shared/ui";
import { Link } from "@/shared/ui/routing/link";
import { cn } from "@/shared/lib/cn";
import type { ProjectHoldings } from "../../model/domain-composition";
import { ReviewFold } from "./ReviewFold";

export interface LegendCounts {
  domains: number;
  capabilities: number;
  elements: number;
  relations: number;
}

/** A relation drawn as the map draws one: two ends and the line between them. */
function RelationGlyph() {
  return (
    <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden className="shrink-0">
      <circle cx={2.5} cy={11.5} r={1.6} fill="var(--color-text-quaternary)" />
      <circle cx={11.5} cy={2.5} r={1.6} fill="var(--color-text-quaternary)" />
      <path d="M3.6 10.4 10.4 3.6" stroke="var(--color-text-quaternary)" />
    </svg>
  );
}

function Count({ glyph, label, value, testId }: { glyph: ReactNode; label: string; value: number; testId: string }) {
  return (
    <span data-testid={testId} className="inline-flex items-center gap-[7px]">
      {glyph}
      {label}
      <b className="font-mono text-body leading-body font-[var(--font-weight-strong)] tabular-nums text-[color:var(--color-text-primary)]">{value}</b>
    </span>
  );
}

/** Names the line below the counts says before it only counts the rest. */
const UNHELD_NAMED = 3;

/** What the map draws and these counts do not, each name a way to it on the map; nothing when they agree. */
export function UnheldConcepts({ concepts }: { concepts: ProjectHoldings["unheld"] }) {
  const t = useTranslations("projectPages.detail");
  if (concepts.length === 0) return null;
  const more = concepts.length - UNHELD_NAMED;
  return (
    <p data-testid="project-detail-unheld" className="mt-2 text-label leading-label text-[color:var(--color-text-tertiary)] [word-break:keep-all]">
      {t("unheld", { count: concepts.length })}{" "}
      {concepts.slice(0, UNHELD_NAMED).map((concept, at) => (
        <Fragment key={concept.id}>
          {at > 0 ? ", " : null}
          <Link {...topologyFocusAddress(concept.id)} className="touch-hit-expand text-[color:var(--color-text-secondary)] underline decoration-[color:var(--color-border-strong)] underline-offset-2 hover:text-[color:var(--color-text-primary)]">
            {concept.title}
          </Link>
        </Fragment>
      ))}
      {more > 0 ? ` ${t("unheldMore", { count: more })}` : null}
    </p>
  );
}

/**
 * The census in glyph and number, then the key to the one mark the map below draws: the fold on a
 * concept to review, and when the project last changed.
 * What changed lately is the side column's list. An empty project shows the counts only.
 */
export function CompositionLegend({
  counts,
  updated,
  overlapNote,
  toReview,
  reviewCount,
  showMarks,
}: {
  counts: LegendCounts | null;
  /** When the project last changed; `null` while Git is asked for the date. */
  updated: string | null;
  /** Concepts in several domains are counted once per domain; said in the counts' tooltip. */
  overlapNote: string | null;
  /** Known, still reading Git, or never available (no fold key). */
  toReview: "shown" | "reading" | "absent";
  /** This project's concepts Review lists. */
  reviewCount: number;
  showMarks: boolean;
}) {
  const t = useTranslations("projectPages.detail");
  return (
    <div
      data-testid="project-detail-legend"
      aria-busy={counts === null}
      className="mt-5 flex min-h-5 flex-wrap items-center gap-x-5 gap-y-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]"
    >
      {counts ? (
        <span title={overlapNote ?? undefined} className="contents">
          <Count testId="project-detail-legend-domains" glyph={<OntologyMapKindGlyph kind="domain" size={14} />} label={t("legendDomains")} value={counts.domains} />
          <Count testId="project-detail-legend-capabilities" glyph={<OntologyMapKindGlyph kind="capability" size={14} />} label={t("legendCapabilities")} value={counts.capabilities} />
          <Count testId="project-detail-legend-elements" glyph={<OntologyMapKindGlyph kind="element" size={12} />} label={t("legendElements")} value={counts.elements} />
          <Count testId="project-detail-legend-relations" glyph={<RelationGlyph />} label={t("legendRelations")} value={counts.relations} />
        </span>
      ) : null}
      {counts && showMarks && toReview !== "absent" ? (
        <>
          <span aria-hidden className="h-4 w-px bg-[color:var(--color-border-soft)]" />
          <span data-testid="project-detail-review-legend" className={cn("inline-flex items-center gap-[7px] transition-opacity", toReview === "reading" && "opacity-40")}>
            <ReviewFold large />
            {toReview === "reading" ? t("legendStaleReading") : t("legendStale")}
            {toReview === "shown" ? (
              <b className="font-mono text-body leading-body font-[var(--font-weight-strong)] tabular-nums text-[color:var(--color-text-primary)]">{reviewCount}</b>
            ) : null}
          </span>
        </>
      ) : null}
      <span data-testid="project-detail-updated" className="shrink-0 tabular-nums text-[color:var(--color-text-quaternary)]">
        {updated}
      </span>
    </div>
  );
}
