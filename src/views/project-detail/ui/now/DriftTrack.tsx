import type { DriftMarks } from "../../model/drift-track";
import { TICK_CODE, TICK_DOCUMENT, TICK_DOCUMENT_RECENT, TICK_GONE, Tick, Track } from "./now-parts";

/**
 * When a capability's document last changed (hollow tick) and when its code changed after it (amber
 * tick), on one time axis, the gap between them drawn as the drift itself.
 */
export function DriftTrack({ marks, documentRecent = false }: { marks: DriftMarks; documentRecent?: boolean }) {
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
      {documentPercent !== null ? (
        <Tick testId="project-detail-drift-document" percent={documentPercent} className={documentRecent ? TICK_DOCUMENT_RECENT : TICK_DOCUMENT} />
      ) : null}
      {codePercent !== null ? <Tick testId="project-detail-drift-code" percent={codePercent} className={marks.gone ? TICK_GONE : TICK_CODE} /> : null}
    </Track>
  );
}
