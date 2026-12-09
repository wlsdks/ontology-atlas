import { useState } from "react";
import { useTranslations } from "use-intl";
import { Check } from "lucide-react";
import { Link } from "@/shared/ui/routing/link";
import type { MapEvidenceAvailability } from "@/features/vault-ontology";
import { OntologyMapKindGlyph } from "@/shared/ui";
import { controlClass } from "@/shared/ui/control-class";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { cn } from "@/shared/lib/cn";
import { selectVisibleRows, type ProjectToCheck, type ToCheckReason, type ToCheckRow } from "../../model/project-to-check";
import { DRIFT_WINDOW_DAYS, driftMarks } from "../../model/drift-track";
import { DriftTrack } from "./DriftTrack";
import { ToCheckDialog, useReasonMark } from "./ToCheckDialog";
import { toCheckRowAddress } from "./to-check-address";
import { AXIS_ROW_CLASS, SectionHeader, TICK_CODE, TICK_DOCUMENT, TRACK_ROW_CLASS, Track } from "./now-parts";

const BUSY_ROWS = 3;

/**
 * What to check, as positions in time: each stale capability's document tick and the later code tick
 * on a shared axis, the gap drawn between them. A row with another reason keeps its own mark.
 */
export function DriftList({
  projectName,
  toCheck,
  availability,
  busy,
  slots,
  nowMs,
  linkedId,
  onLink,
}: {
  projectName: string;
  toCheck: ProjectToCheck;
  availability: MapEvidenceAvailability;
  /** The Git walk or the review read is still running. */
  busy: boolean;
  slots: number;
  nowMs: number;
  linkedId: string | null;
  onLink: (conceptId: string | null) => void;
}) {
  const t = useTranslations("projectPages.detail");
  const [dialogOpen, setDialogOpen] = useState(false);
  const visible = selectVisibleRows(toCheck.conceptRows, slots);
  const evidenceNote =
    availability === "app-only" ? t("toCheckEvidenceNeedsFolder")
      : availability === "unreadable" ? t("toCheckEvidenceUnreadable")
        : availability === "no-paths" ? t("toCheckEvidenceNoPaths")
          : undefined;

  return (
    <section data-testid="project-detail-drift" aria-labelledby="project-detail-to-check-title" aria-busy={busy} className="min-w-0">
      <SectionHeader
        id="project-detail-to-check-title"
        testId="project-detail-to-check-heading"
        title={t("toCheckHeading")}
        count={busy ? "…" : toCheck.conceptCount}
        door={
          !busy && toCheck.rows.length > visible.length ? (
            <button
              type="button"
              data-testid="project-detail-to-check-view-all"
              onClick={() => setDialogOpen(true)}
              className={controlClass({ shape: "link", tone: "accent", className: "touch-hit-expand text-label tabular-nums" })}
            >
              {t("toCheckViewAll", { count: toCheck.conceptCount })}
            </button>
          ) : null
        }
      />
      {busy ? (
        <>
          <p data-testid="project-detail-to-check-reading" className="mt-1.5 mb-2.5 text-label leading-label text-[color:var(--color-text-tertiary)]">
            {t("toCheckReading")}
          </p>
          {Array.from({ length: BUSY_ROWS }, (_, index) => (
            <div key={index} aria-hidden className="flex h-7 items-center gap-2.5">
              <span className="h-2.5 w-[110px] shrink-0 rounded-full bg-[color:var(--color-overlay-2)]" />
              <span className="h-0.5 flex-1 bg-[color:var(--color-overlay-2)]" />
            </div>
          ))}
        </>
      ) : visible.length === 0 ? (
        <div
          data-testid="project-detail-to-check-empty"
          title={evidenceNote}
          className="mt-3 flex h-11 items-center gap-2.5 rounded-card border border-[color:var(--color-border-soft)] px-3"
        >
          <Check size={ICON_SIZE.sm} aria-hidden className="shrink-0 text-[color:var(--color-text-tertiary)]" />
          <span className="text-body leading-body text-[color:var(--color-text-secondary)]">{t("toCheckNone")}</span>
        </div>
      ) : (
        <>
          <div aria-hidden className={cn(AXIS_ROW_CLASS, "pl-[var(--namew)]")}>
            <span className="inline-flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1">
                <span className={cn("size-2 rounded-full", TICK_DOCUMENT)} />
                {t("driftKeyDoc")}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className={cn("size-2 rounded-full", TICK_CODE)} />
                {t("driftKeyCode")}
              </span>
            </span>
            <span>{t("driftAxis", { days: DRIFT_WINDOW_DAYS })}</span>
          </div>
          <ul data-testid="project-detail-to-check-rows" className="flex flex-col">
            {visible.map((row) => (
              <li key={`${row.reason}:${row.nodeId}`} className="min-w-0">
                <DriftRow row={row} nowMs={nowMs} linked={linkedId === row.nodeId} onLink={onLink} />
              </li>
            ))}
          </ul>
        </>
      )}
      <ToCheckDialog open={dialogOpen} onClose={() => setDialogOpen(false)} projectName={projectName} rows={toCheck.rows} />
    </section>
  );
}

function DriftRow({ row, nowMs, linked, onLink }: { row: ToCheckRow; nowMs: number; linked: boolean; onLink: (id: string | null) => void }) {
  const t = useTranslations("projectPages.detail");
  const tAge = useTranslations("editProvenance.age");
  const markOf = useReasonMark();
  const marks = row.reason === "stale" ? driftMarks(row, nowMs) : null;
  const ago = (days: number | null) =>
    days === null ? t("driftUnknown") : days === 0 ? t("changedToday") : days === 1 ? tAge("yesterday") : tAge("daysAgo", { count: days });
  const label = marks
    ? t("driftRowLabel", { name: row.name, doc: ago(marks.documentAgo), code: marks.gone ? t("driftGone") : ago(marks.codeAgo) })
    : `${row.name}: ${markOf(row)}`;
  const title = row.reason === "raised" && row.note ? t("toCheckRaisedNote", { note: row.note }) : row.path;
  return (
    <Link
      {...toCheckRowAddress(row)}
      data-testid="project-detail-drift-row"
      data-reason={row.reason}
      aria-label={label}
      title={title}
      onPointerEnter={() => onLink(row.nodeId)}
      onPointerLeave={() => onLink(null)}
      onFocus={() => onLink(row.nodeId)}
      onBlur={() => onLink(null)}
      className={cn(TRACK_ROW_CLASS, linked && "bg-[color:var(--color-overlay-2)]")}
    >
      <span className="flex min-w-0 items-center gap-[7px] px-1.5 text-body leading-body">
        <OntologyMapKindGlyph kind={row.kind} size={12} />
        <span className="min-w-0 truncate text-[color:var(--color-text-primary)]">{row.name}</span>
      </span>
      {marks ? (
        <DriftTrack marks={marks} />
      ) : (
        <Track>
          <ReasonMark reason={row.reason} />
        </Track>
      )}
    </Link>
  );
}

/** A reason other than drift, as a mark at the track's end: what waits now, not when. */
function ReasonMark({ reason }: { reason: ToCheckReason }) {
  const place = "absolute top-1/2 right-0 -mt-1 size-2";
  switch (reason) {
    case "raised":
      return <span data-mark="raised" className={cn(place, "rotate-45 bg-[color:var(--color-text-primary)]")} />;
    case "changed-since-review":
      return (
        <span data-mark="changed-since-review" className={cn(place, "flex items-center justify-center rounded-full border-[1.25px] border-[color:var(--color-status-warning)] bg-[color:var(--color-canvas)]")}>
          <span className="size-0.5 rounded-full bg-[color:var(--color-status-warning)]" />
        </span>
      );
    case "unverifiable":
      return <span data-mark="unverifiable" className={cn(place, "rounded-full border border-dashed border-[color:var(--color-text-tertiary)] bg-[color:var(--color-canvas)]")} />;
    case "definition-missing":
      return <span data-mark="definition-missing" className={cn(place, "rounded-micro border border-dashed border-[color:var(--color-text-tertiary)] bg-[color:var(--color-canvas)]")} />;
    case "stale":
      return null;
  }
}
