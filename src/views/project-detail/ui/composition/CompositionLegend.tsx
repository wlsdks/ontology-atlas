import type { ReactNode } from "react";
import { useTranslations } from "use-intl";
import { OntologyMapKindGlyph } from "@/shared/ui";
import { cn } from "@/shared/lib/cn";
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

/**
 * The census in glyph and number, then the key to the one mark the map below draws: the fold on a
 * concept to review.
 * What changed lately is the side column's list. An empty project shows the counts only.
 */
export function CompositionLegend({
  counts,
  overlapNote,
  toReview,
  showMarks,
}: {
  counts: LegendCounts | null;
  /** Concepts in several domains are counted once per domain; said in the counts' tooltip. */
  overlapNote: string | null;
  /** Known, still reading Git, or never available (no fold key). */
  toReview: "shown" | "reading" | "absent";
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
          </span>
        </>
      ) : null}
    </div>
  );
}
