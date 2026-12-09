import { useLayoutEffect, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { Check } from "lucide-react";
import { Link } from "@/shared/ui/routing/link";
import { topologyFocusAddress } from "@/entities/project";
import type { MapEvidenceAvailability } from "@/features/vault-ontology";
import { OntologyMapKindGlyph } from "@/shared/ui";
import { controlClass } from "@/shared/ui/control-class";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { cn } from "@/shared/lib/cn";
import { selectVisibleGroups, type ProjectToCheck, type ToCheckReason, type ToCheckRow } from "../../model/project-to-check";
import { DRIFT_WINDOW_DAYS, driftMarks, type DriftMarks } from "../../model/drift-track";
import { placeAxisLabels } from "../../model/drift-axis-labels";
import { useNameMeasure } from "../composition/use-composition-frame";
import { StaleFold } from "../composition/StaleFold";
import { DriftTrack } from "./DriftTrack";
import { ToCheckDialog, useReasonHeading, useReasonMark, useRowAction } from "./ToCheckDialog";
import { toCheckRowAddress } from "./to-check-address";
import { AXIS_ROW_CLASS, SectionHeader, useAgeWords } from "./now-parts";

const BUSY_ROWS = 3;
/** Room kept between two labels under the axis. */
const LABEL_GAP_PX = 8;

/**
 * What to check, grouped under a header per reason with its count. Every row names its concept (a
 * door to it on the map) and its own action (where it is settled); a row whose code changed after
 * its document also draws both times on a 14-day axis, each tick labelled.
 */
export function ToCheckList({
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
  const headingOf = useReasonHeading();
  const [dialogOpen, setDialogOpen] = useState(false);
  const groups = selectVisibleGroups(toCheck.conceptRows, slots);
  const shownRows = groups.reduce((total, group) => total + group.rows.length, 0);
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
          !busy && toCheck.rows.length > shownRows ? (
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
            <div key={index} aria-hidden className="flex h-8 items-center gap-2.5">
              <span className="h-2.5 w-[110px] shrink-0 rounded-full bg-[color:var(--color-overlay-2)]" />
              <span className="h-0.5 flex-1 bg-[color:var(--color-overlay-2)]" />
            </div>
          ))}
        </>
      ) : groups.length === 0 ? (
        <div
          data-testid="project-detail-to-check-empty"
          title={evidenceNote}
          className="mt-3 flex h-11 items-center gap-2.5 rounded-card border border-[color:var(--color-border-soft)] px-3"
        >
          <Check size={ICON_SIZE.sm} aria-hidden className="shrink-0 text-[color:var(--color-text-tertiary)]" />
          <span className="text-body leading-body text-[color:var(--color-text-secondary)]">{t("toCheckNone")}</span>
        </div>
      ) : (
        <div className="mt-2 flex flex-col gap-3">
          {groups.map((group) => (
            <section key={group.reason} data-testid="project-detail-to-check-group" data-reason={group.reason} aria-label={headingOf[group.reason](group.total)} className="min-w-0">
              <h3 className="flex h-6 min-w-0 items-center gap-2 px-1.5 text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">
                <ReasonMark reason={group.reason} />
                <span className="min-w-0 truncate">{headingOf[group.reason](group.total)}</span>
              </h3>
              {group.reason === "stale" ? (
                // The axis's scale, said once for every row under it; the rows name only their own ticks.
                <div aria-hidden data-testid="project-detail-drift-scale" className={cn(AXIS_ROW_CLASS, "mt-0 mr-3 ml-1.5")}>
                  <span>{t("changedAxisStart", { days: DRIFT_WINDOW_DAYS })}</span>
                  <span>{t("changedToday")}</span>
                </div>
              ) : null}
              <ul className="flex flex-col gap-0.5">
                {group.rows.map((row) => (
                  <li key={`${row.reason}:${row.nodeId}`} className="min-w-0">
                    <ToCheckRowItem row={row} nowMs={nowMs} linked={linkedId === row.nodeId} onLink={onLink} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      <ToCheckDialog open={dialogOpen} onClose={() => setDialogOpen(false)} projectName={projectName} rows={toCheck.rows} />
    </section>
  );
}

function ToCheckRowItem({ row, nowMs, linked, onLink }: { row: ToCheckRow; nowMs: number; linked: boolean; onLink: (id: string | null) => void }) {
  const t = useTranslations("projectPages.detail");
  const ageOf = useAgeWords();
  const markOf = useReasonMark();
  const actionOf = useRowAction();
  const marks = row.reason === "stale" ? driftMarks(row, nowMs) : null;
  const ago = (days: number | null) => (days === null ? t("driftUnknown") : ageOf(days));
  const label = marks
    ? t("driftRowLabel", { name: row.name, doc: ago(marks.documentAgo), code: marks.gone ? t("driftGone") : ago(marks.codeAgo) })
    : `${row.name}: ${markOf(row)}`;
  const action = actionOf(row);
  const link = { onPointerEnter: () => onLink(row.nodeId), onPointerLeave: () => onLink(null), onFocus: () => onLink(row.nodeId), onBlur: () => onLink(null) };
  return (
    <div
      data-testid="project-detail-drift-row"
      data-reason={row.reason}
      title={row.reason === "raised" && row.note ? t("toCheckRaisedNote", { note: row.note }) : row.path}
      className={cn("group/row min-w-0 rounded-chip transition-colors hover:bg-[color:var(--color-overlay-2)]", linked && "bg-[color:var(--color-overlay-2)]")}
    >
      <div className="flex h-8 min-w-0 items-center gap-2 px-1.5">
        <Link
          {...topologyFocusAddress(row.nodeId)}
          {...link}
          data-testid="project-detail-to-check-name"
          aria-label={label}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-micro text-body leading-body focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
        >
          <OntologyMapKindGlyph kind={row.kind} size={row.kind === "element" ? 10 : 12} />
          <span className="min-w-0 truncate text-[color:var(--color-text-primary)]">{row.name}</span>
        </Link>
        <Link
          {...toCheckRowAddress(row)}
          {...link}
          data-testid="project-detail-to-check-act"
          aria-label={`${action}: ${row.name}`}
          className="inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-micro px-1.5 text-label leading-label text-[color:var(--color-text-tertiary)] transition-colors group-hover/row:text-[color:var(--color-text-primary)] hover:bg-[color:var(--color-overlay-3)] hover:text-[color:var(--color-text-primary)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
        >
          {action}
        </Link>
      </div>
      {marks ? <DriftAxis marks={marks} /> : null}
    </div>
  );
}

/** The 14-day axis under a drift row: the two ticks, each named; the scale is the group's. */
function DriftAxis({ marks }: { marks: DriftMarks }) {
  const t = useTranslations("projectPages.detail");
  const ageOf = useAgeWords();
  const measure = useNameMeasure();
  const trackRef = useRef<HTMLDivElement>(null);
  const [trackPx, setTrackPx] = useState(0);
  useLayoutEffect(() => {
    const node = trackRef.current;
    if (!node) return;
    const read = () => setTrackPx(node.offsetWidth);
    read();
    const observer = new ResizeObserver(read);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const ago = (days: number | null) => (days === null ? t("driftUnknown") : ageOf(days));
  const text = {
    document: t("inspectorDoc", { ago: ago(marks.documentAgo) }),
    code: t("inspectorCode", { ago: marks.gone ? t("driftGone") : ago(marks.codeAgo) }),
    both: t("tileDrift", { doc: ago(marks.documentAgo), code: marks.gone ? t("driftGone") : ago(marks.codeAgo) }),
  };
  const places = placeAxisLabels(
    marks,
    trackPx,
    { document: measure(text.document, "label"), code: measure(text.code, "label"), both: measure(text.both, "label") },
    LABEL_GAP_PX,
  );
  const label = (key: keyof typeof text, tone: string) =>
    places[key] === null ? null : (
      <span key={key} data-testid={`project-detail-drift-label-${key}`} className={cn("absolute top-0 whitespace-nowrap", tone)} style={{ left: places[key]! }}>
        {text[key]}
      </span>
    );
  return (
    <div aria-hidden className="mx-1.5 pb-1.5">
      <div className="-mt-1">
        <DriftTrack marks={marks} capBeyond={false} />
      </div>
      {/* The track stops 6px short of the row's end; the labels share its width. */}
      <div ref={trackRef} className="relative mr-1.5 -mt-1.5 h-4 text-label leading-label">
        {label("document", "text-[color:var(--color-text-secondary)]")}
        {label("code", "text-[color:var(--color-amber-source-text-a95)]")}
        {label("both", "text-[color:var(--color-amber-source-text-a95)]")}
      </div>
    </div>
  );
}

/** A reason's mark beside its header: what waits now, by shape as well as ink. */
function ReasonMark({ reason }: { reason: ToCheckReason }) {
  switch (reason) {
    case "stale":
      return <StaleFold />;
    case "raised":
      return <span data-mark="raised" aria-hidden className="size-2 shrink-0 rotate-45 bg-[color:var(--color-text-primary)]" />;
    case "changed-since-review":
      return (
        <span data-mark="changed-since-review" aria-hidden className="flex size-2 shrink-0 items-center justify-center rounded-full border-[1.25px] border-[color:var(--color-status-warning)]">
          <span className="size-0.5 rounded-full bg-[color:var(--color-status-warning)]" />
        </span>
      );
    case "unverifiable":
      return <span data-mark="unverifiable" aria-hidden className="size-2 shrink-0 rounded-full border border-dashed border-[color:var(--color-text-tertiary)]" />;
    case "definition-missing":
      return <span data-mark="definition-missing" aria-hidden className="size-2 shrink-0 rounded-micro border border-dashed border-[color:var(--color-text-tertiary)]" />;
  }
}
