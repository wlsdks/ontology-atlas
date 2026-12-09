import { useTranslations } from "use-intl";
import type { DriftMarks } from "../../model/drift-track";
import { cn } from "@/shared/lib/cn";
import { TICK_CODE, TICK_DOCUMENT, TICK_DOCUMENT_RECENT, TICK_GONE, Tick, Track } from "./now-parts";

/**
 * When a capability's document last changed (hollow tick) and when its code changed after it (amber
 * tick), on one time axis, the gap between them drawn as the drift itself. `capBeyond` is off where
 * labels under the axis already name an age older than it.
 */
export function DriftTrack({ marks, documentRecent = false, capBeyond = true }: { marks: DriftMarks; documentRecent?: boolean; capBeyond?: boolean }) {
  const t = useTranslations("projectPages.detail");
  const { documentPercent, codePercent } = marks;
  return (
    <Track>
      {documentPercent !== null && codePercent !== null ? (
        <span
          data-testid="project-detail-drift-span"
          className="absolute top-1/2 -mt-px h-0.5 bg-[color:var(--color-amber-source-a50)]"
          style={{ left: `${Math.min(documentPercent, codePercent)}%`, right: `${100 - Math.max(documentPercent, codePercent)}%` }}
        />
      ) : null}
      {documentPercent !== null && !marks.documentBeyond ? (
        <Tick testId="project-detail-drift-document" percent={documentPercent} className={documentRecent ? TICK_DOCUMENT_RECENT : TICK_DOCUMENT} />
      ) : null}
      {codePercent !== null && !marks.codeBeyond ? <Tick testId="project-detail-drift-code" percent={codePercent} className={marks.gone ? TICK_GONE : TICK_CODE} /> : null}
      {capBeyond && marks.beyondDays !== null ? (
        // Older than the axis: a cap at its left edge says how old, where the tick would pin.
        <span
          data-testid="project-detail-drift-beyond"
          className={cn(
            "absolute top-1/2 left-0 -translate-y-1/2 rounded-micro border bg-[color:var(--color-panel)] px-1 font-mono text-caption leading-caption tabular-nums",
            marks.codeBeyond && !marks.documentBeyond
              ? "border-[color:var(--color-status-warning)] text-[color:var(--color-status-warning)]"
              : "border-[color:var(--color-text-tertiary)] text-[color:var(--color-text-tertiary)]",
          )}
        >
          {t("driftBeyond", { days: marks.beyondDays })}
        </span>
      ) : null}
    </Track>
  );
}
