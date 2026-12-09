import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useFormatter } from "use-intl";
import { useRovingRows } from "@/shared/lib/list-rows/use-roving-rows";
import { describeSnapshotSubject } from "@/shared/lib/git/atlas-git-record";
import type { GitCommitInfo } from "@/shared/lib/git/tauri-git";
import { controlClass } from "@/shared/ui";
import { StateMark, type StateShape } from "@/shared/ui/marks/state-mark";
import { cn } from "@/shared/lib/cn";
import { stepRowMotionClass, stepRowUsesStagger } from "../lib/step-row-motion";
import { humanizeStepSubject, stepFileNames, stripConventionalPrefix } from "../lib/step-title";
import type { Translator } from "../lib/translator";
import type { Spine, SpineEnds, TimelineItem, TimelineSection } from "../model/timeline-model";
import type { StationId } from "../model/track-model";
import type { WorkbenchSelection } from "../model/use-workbench-selection";
import { ConceptGlyph } from "./ConceptGlyph";
import { timelineSectionId } from "./sync-track/SyncTrack";

const MAX_STAGGER_INDEX = 8;

function staggerStyle(index: number): React.CSSProperties {
  return { "--git-row-index": Math.min(index, MAX_STAGGER_INDEX) } as React.CSSProperties;
}

const STEP_CONCEPT_SLOTS = 2;

/**
 * A step's concept names, as many as fit whole: two only when there are exactly two and both
 * fit on the painted row (measured, since the column follows the window), else one whole name
 * and a count.
 */
function StepConceptNames({
  concepts,
  more,
  recent,
  staleIds,
}: {
  concepts: readonly { id: string; label: string; kind: string }[];
  more: (count: number) => string;
  recent: boolean;
  staleIds: ReadonlySet<string>;
}) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const lastWidth = useRef(0);
  const pair = concepts.length === STEP_CONCEPT_SLOTS;
  useLayoutEffect(() => {
    if (!pair || collapsed || !ref.current) return;
    const cut = [...ref.current.querySelectorAll<HTMLElement>("[data-step-concept-name]")].some(
      (name) => name.scrollWidth > name.clientWidth + 1,
    );
    // A truncation is only knowable after layout; switching before paint keeps the cut pair
    // from ever showing.
    if (cut) setCollapsed(true);
  }, [pair, collapsed, concepts]);
  useEffect(() => {
    const node = ref.current;
    if (!pair || !node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const width = Math.round(entry.contentRect.width);
      if (lastWidth.current && width > lastWidth.current + 8) setCollapsed(false);
      lastWidth.current = width;
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [pair]);
  const slots = concepts.length > STEP_CONCEPT_SLOTS || collapsed ? 1 : STEP_CONCEPT_SLOTS;
  return (
    <span ref={ref} className="flex min-w-0 flex-1 items-center gap-2.5">
      {concepts.slice(0, slots).map((concept) => (
        <span key={concept.id} className="inline-flex min-w-0 shrink items-center gap-1.5">
          <ConceptGlyph kind={concept.kind} size={13} recent={recent} stale={staleIds.has(concept.id)} />
          <span className="truncate" title={concept.label} data-step-concept-name="">{concept.label}</span>
        </span>
      ))}
      {concepts.length > slots ? (
        <span
          className="shrink-0 text-label font-normal text-[color:var(--color-text-quaternary)]"
          title={concepts.slice(slots).map((concept) => concept.label).join(", ")}
        >
          {more(concepts.length - slots)}
        </span>
      ) : null}
    </span>
  );
}

/**
 * The step list's scroll box: while it has room for another row and older steps exist it
 * reads the next page itself, so it is never half empty.
 */
export function StepListScroller({
  hasMore,
  busy,
  onMore,
  className,
  children,
}: {
  hasMore: boolean;
  busy: boolean;
  onMore: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [roomy, setRoomy] = useState(false);
  /*
   * Which edges hide rows; each such edge fades by `--tabbar-edge-fade`, the mask other
   * scrolling lists use, so hidden rows are visible as such.
   */
  const [edge, setEdge] = useState({ top: false, bottom: false });
  const readEdge = useCallback(() => {
    const element = ref.current;
    if (!element || element.clientHeight < 1) return;
    const top = element.scrollTop > 1;
    const bottom = element.scrollHeight - element.clientHeight - element.scrollTop > 1;
    setEdge((previous) => (previous.top === top && previous.bottom === bottom ? previous : { top, bottom }));
  }, []);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const read = () => {
      readEdge();
      // An unmeasured box (a test DOM, a hidden panel) has no room to fill.
      if (element.clientHeight < 1) return setRoomy(false);
      const rowHeightPx = Number.parseFloat(getComputedStyle(element).getPropertyValue("--git-row-h")) || 40;
      setRoomy(element.scrollHeight - element.clientHeight < rowHeightPx);
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(element);
    const list = element.firstElementChild;
    if (list) observer.observe(list);
    return () => observer.disconnect();
  }, [readEdge]);
  useEffect(() => {
    if (roomy && hasMore && !busy) onMore();
  }, [roomy, hasMore, busy, onMore]);
  const fade = "var(--tabbar-edge-fade)";
  const mask =
    edge.top && edge.bottom
      ? `linear-gradient(to bottom, transparent 0, black ${fade}, black calc(100% - ${fade}), transparent 100%)`
      : edge.bottom
        ? `linear-gradient(to bottom, black calc(100% - ${fade}), transparent 100%)`
        : edge.top
          ? `linear-gradient(to bottom, transparent 0, black ${fade})`
          : undefined;
  return (
    <div
      ref={ref}
      data-testid="atlas-git-steps-scroll"
      data-edge-bottom={edge.bottom ? "true" : undefined}
      onScroll={readEdge}
      style={mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined}
      className={cn("min-h-0 pb-3 max-xl:overflow-y-auto xl:flex-1 xl:overflow-y-auto", className)}
    >
      {children}
    </div>
  );
}

/** A changed file as its timeline row draws it. */
export interface PendingRow {
  path: string;
  label: string;
  /** The concept's kind; `null` for a file that carries no concept. */
  kind: string | null;
  status: string;
  delta: { added: number; removed: number } | null;
  stale: boolean;
}

const DAY_MS = 86_400_000;

/** One row of the timeline: mark on the spine, the names and why, then when or how much. */
const ROW =
  "relative grid w-full min-h-[46px] grid-cols-[24px_minmax(0,1fr)_auto] items-center border-l-2 border-l-transparent py-1 pr-3.5 pl-1.5 text-left transition-colors hover:bg-[color:var(--color-overlay-1)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)] aria-[current=true]:border-l-[color:var(--color-indigo-brand)] aria-[current=true]:bg-[color:var(--color-overlay-2)] aria-expanded:border-l-[color:var(--color-indigo-brand)] aria-expanded:bg-[color:var(--color-overlay-2)]";

/** The spine runs at the mark column's centre; its stroke says where the stretch lives. */
const SPINE_BASE = "relative before:pointer-events-none before:absolute before:top-0 before:bottom-0 before:left-[19px] before:content-['']";
const SPINE_STROKE: Readonly<Record<Spine, string>> = {
  remote: "before:border-l before:border-dashed before:border-[color:var(--color-indigo-line-a54)]",
  local: "before:border-l-[1.5px] before:border-[color:var(--color-indigo-line-a90)]",
  shared: "before:border-l before:border-[color:var(--color-indigo-line-a20)]",
  neutral: "before:border-l before:border-[color:var(--color-divider)]",
};

function spineClass(ends: SpineEnds): string {
  return cn(SPINE_BASE, SPINE_STROKE[ends.spine], ends.first && "before:top-1/2", ends.last && "before:bottom-1/2");
}

const SECTION_SHAPE: Readonly<Record<TimelineSection, StateShape>> = {
  remote: "diamond",
  pending: "hollow",
  clean: "zero",
  unpushed: "half",
  shared: "check",
  commits: "dot",
};

const STATION_OF: Partial<Record<TimelineSection, StationId>> = {
  remote: "remote",
  pending: "pending",
  unpushed: "unpushed",
};

function RowMark({ shape }: { shape: StateShape }) {
  return (
    <span className="relative z-[1] grid place-items-center">
      <i className="grid size-4 place-items-center rounded-full bg-[color:var(--color-canvas)] group-aria-[current=true]:bg-transparent group-aria-expanded:bg-transparent">
        <StateMark shape={shape} />
      </i>
    </span>
  );
}

function FilePips({ files }: { files: readonly { status: string }[] }) {
  if (files.length === 0) return null;
  return (
    <span aria-hidden className="inline-flex items-center gap-0.5">
      {files.slice(0, MAX_PIPS).map((file, index) => (
        <i
          key={index}
          className={cn(
            "block h-[9px] w-[5px]",
            file.status === "added"
              ? "bg-[color:var(--color-status-success)]"
              : file.status === "deleted"
                ? "border border-[color:var(--color-danger-text)]"
                : "bg-[color:var(--color-text-tertiary)]",
          )}
        />
      ))}
      {files.length > MAX_PIPS ? (
        <span className="ml-0.5 font-mono text-caption text-[color:var(--color-text-quaternary)]">{files.length}</span>
      ) : null}
    </span>
  );
}

const MAX_PIPS = 8;

/** Lines added and removed; a new document has nothing to remove, so it shows only its additions. */
function Delta({ delta, isNew }: { delta: { added: number; removed: number } | null; isNew: boolean }) {
  if (!delta) return null;
  return (
    <span className="font-mono text-label whitespace-nowrap tabular-nums">
      <span className="text-[color:var(--color-success-text-a90)]">{`+${delta.added}`}</span>{" "}
      {!isNew ? (
        <span className="text-[color:var(--color-danger-text)]">{`−${delta.removed}`}</span>
      ) : null}
    </span>
  );
}

function pendingStatusKey(status: string, isDocument: boolean): string {
  const noun = isDocument ? "" : "File";
  if (status === "added") return `docReader${noun}New`;
  if (status === "deleted") return `docReader${noun}Deleted`;
  if (status === "renamed") return `docReader${noun}Renamed`;
  return `docReader${noun}Changed`;
}

/**
 * The timeline: one list in a fixed order, so where a row sits says where its work lives. Only
 * on the remote, not committed (one row per changed document, the commit confirm right after
 * them), committed but only here, then shared, grouped by day. No tabs: history never hides
 * behind one. One tab stop, arrows between rows; a press selects, never writes.
 */
export function StepList({
  t,
  items,
  history,
  hasMore,
  moreBusy,
  onMore,
  concepts,
  staleIds,
  settledHash,
  pendingRows,
  pendingNote,
  shownPendingPath,
  onSelectPending,
  selection,
  setSelection,
  upstream,
  pullBusy,
  checkedAgo,
  composer,
  referenceMs,
}: {
  t: Translator;
  items: readonly TimelineItem[];
  history: GitCommitInfo[];
  hasMore: boolean;
  moreBusy: boolean;
  onMore: () => void;
  concepts: ReadonlyMap<string, readonly { id: string; label: string; kind: string }[]>;
  staleIds: ReadonlySet<string>;
  settledHash?: string | null;
  pendingRows: readonly PendingRow[];
  pendingNote: string;
  shownPendingPath: string | null;
  onSelectPending: (path: string) => void;
  selection: WorkbenchSelection;
  setSelection: (v: WorkbenchSelection) => void;
  upstream: string | null;
  pullBusy: boolean;
  checkedAgo: string | null;
  composer: React.ReactNode;
  referenceMs: number;
}) {
  const format = useFormatter();
  /*
   * A jump from a document's history can select a row far below the fold; `nearest` never moves
   * a row already visible, so an ordinary click does not scroll.
   */
  const revealSelectedRow = useCallback((node: HTMLButtonElement | null) => {
    if (node && typeof node.scrollIntoView === "function") node.scrollIntoView({ block: "nearest" });
  }, []);
  const rowCount =
    items.filter((item) => item.type === "remote-row" || item.type === "pending-row" || item.type === "commit-row").length +
    (hasMore ? 1 : 0);
  const listRef = useRef<HTMLUListElement | null>(null);
  const roving = useRovingRows({ count: rowCount, listRef });
  let rowIndex = 0;
  const rowProps = () => {
    const index = rowIndex++;
    return {
      "data-row-index": index,
      tabIndex: roving.tabIndexOf(index),
      onFocus: () => roving.onRowFocus(index),
    };
  };
  const clockOf = (isoTime: string, fallback: string) => {
    const at = new Date(isoTime);
    if (Number.isNaN(at.getTime())) return fallback;
    try {
      return format.dateTime(at, { hour: "numeric", minute: "2-digit" });
    } catch {
      return fallback;
    }
  };

  const sectionHead = (section: TimelineSection, count: number | null) => {
    const label =
      section === "remote"
        ? t("track.section.remote")
        : section === "pending"
          ? t("track.section.pending")
          : section === "clean"
            ? t("track.section.clean")
            : section === "unpushed"
              ? upstream
                ? t("track.section.unpushed")
                : t("track.section.unpushedLocal")
              : section === "commits"
                ? t("track.section.commits")
                : t("track.section.shared", { upstream: upstream ?? "" });
    const note =
      section === "remote"
        ? checkedAgo
          ? t("track.checkedAgo", { when: checkedAgo })
          : null
        : section === "pending"
          ? pendingNote
          : section === "clean"
            ? t("track.section.cleanNote")
            : section === "unpushed"
              ? t("track.unpushedState")
              : null;
    const station = STATION_OF[section];
    return (
      <li
        key={`section-${section}`}
        id={station ? timelineSectionId(station) : undefined}
        data-testid="atlas-git-section"
        data-section={section}
        className="grid h-[30px] grid-cols-[24px_minmax(0,1fr)_auto] items-center pt-1.5 pr-4 pl-2 text-label leading-label"
      >
        <span aria-hidden className="grid place-items-center">
          <StateMark shape={SECTION_SHAPE[section]} />
        </span>
        <h3
          className={cn(
            "flex min-w-0 items-baseline gap-1.5 truncate font-[var(--font-weight-emphasis)]",
            section === "clean" ? "text-[color:var(--color-text-tertiary)]" : "text-[color:var(--color-text-secondary)]",
          )}
        >
          <span className="truncate">{label}</span>
          {count !== null ? (
            <span className="font-mono font-normal text-[color:var(--color-text-tertiary)] tabular-nums">{count}</span>
          ) : null}
        </h3>
        {note ? <span className="truncate pl-2 text-[color:var(--color-text-quaternary)]">{note}</span> : null}
      </li>
    );
  };

  /*
   * One pass before drawing: whether a commit row sits under a day label (then it shows its
   * clock time), and which row is the first of a station's section (the track focuses it). O(n).
   */
  const underDay = new Set<number>();
  const firstOf = new Map<number, StationId>();
  {
    let byDay = false;
    let pendingStation: StationId | null = null;
    items.forEach((item, index) => {
      if (item.type === "section") {
        byDay = false;
        pendingStation = STATION_OF[item.section] ?? null;
      } else if (item.type === "day") {
        byDay = true;
      } else if (item.type !== "composer") {
        if (byDay) underDay.add(index);
        if (pendingStation) firstOf.set(index, pendingStation);
        pendingStation = null;
      }
    });
  }
  const firstMark = (index: number) => {
    const mark = firstOf.get(index);
    return mark ? { "data-section-first": mark } : {};
  };
  const hasCommits = items.some((item) => item.type === "commit-row");

  return (
    <ul data-testid="atlas-git-steps" className="flex flex-col" ref={listRef} onKeyDown={roving.onKeyDown}>
      {items.map((item, itemIndex) => {
        if (item.type === "section") {
          return sectionHead(item.section, item.count);
        }
        if (item.type === "day") {
          return (
            <li
              key={`day-${item.bucket.key}`}
              aria-hidden
              className={cn(
                "relative pt-2 pr-4 pb-0.5 pl-[30px] text-caption leading-caption text-[color:var(--color-text-quaternary)]",
                item.continues && cn(SPINE_BASE, SPINE_STROKE[item.spine]),
              )}
            >
              {item.bucket.relation === "today"
                ? t("track.row.today")
                : item.bucket.relation === "yesterday"
                  ? t("track.row.yesterday", { date: item.bucket.date })
                  : item.bucket.date}
            </li>
          );
        }
        if (item.type === "composer") {
          return (
            <li key="composer" className="list-none">
              {composer}
            </li>
          );
        }
        if (item.type === "remote-row") {
          const selected = selection.kind === "remote";
          return (
            <li key="remote-row" className={spineClass(item)}>
              <button
                type="button"
                data-testid="atlas-git-behind-row"
                {...rowProps()}
                {...firstMark(itemIndex)}
                aria-current={selected ? "true" : undefined}
                onClick={() => setSelection({ kind: "remote" })}
                className={cn("group", ROW)}
              >
                <RowMark shape="diamond" />
                <span className="flex min-w-0 flex-col gap-px pl-1">
                  <span className="truncate text-body-lg leading-body-lg font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">
                    {pullBusy ? t("track.pulling") : t("track.row.remote", { count: item.behind })}
                  </span>
                  <span className="truncate text-label leading-label text-[color:var(--color-text-tertiary)]">
                    {t("track.row.remoteNote")}
                  </span>
                </span>
                <span className="pl-2.5 text-label whitespace-nowrap text-[color:var(--color-text-tertiary)]">{upstream}</span>
              </button>
            </li>
          );
        }
        if (item.type === "pending-row") {
          const row = pendingRows[item.index];
          if (!row) return null;
          const selected = selection.kind === "pending" && shownPendingPath === row.path;
          return (
            <li key={`pending-${row.path}`} className={spineClass(item)}>
              <button
                type="button"
                data-testid="atlas-git-change-row"
                {...rowProps()}
                {...firstMark(itemIndex)}
                title={row.path}
                aria-current={selected ? "true" : undefined}
                onClick={() => onSelectPending(row.path)}
                className={cn("group", ROW)}
              >
                <RowMark shape="hollow" />
                <span className="flex min-w-0 flex-col gap-px pl-1">
                  <span className="flex min-w-0 items-center gap-1.5 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
                    {row.kind ? <ConceptGlyph kind={row.kind} size={14} recent stale={row.stale} /> : null}
                    <span className={cn("truncate", !row.kind && "font-mono text-body")}>{row.label}</span>
                  </span>
                  <span className="truncate text-label leading-label text-[color:var(--color-text-tertiary)]">
                    {t(pendingStatusKey(row.status, row.kind !== null))} · <span className="font-mono">{row.path}</span>
                  </span>
                </span>
                <span className="pl-2.5">
                  <Delta delta={row.delta} isNew={row.status === "added"} />
                </span>
              </button>
            </li>
          );
        }
        const commit = history[item.index];
        if (!commit) return null;
        const summary = describeSnapshotSubject(commit.subject);
        const human = humanizeStepSubject(t, commit.subject);
        const headline = human ?? stripConventionalPrefix(commit.subject);
        const why = human ? t("stepAutoSubject", { summary: human }) : stripConventionalPrefix(commit.subject);
        const stepConcepts = concepts.get(commit.hash) ?? [];
        const names = summary.slugs.join(", ");
        const trail = summary.overflow > 0 ? t("moreSlugs", { count: summary.overflow }) : "";
        const expanded = selection.kind === "commit" && selection.hash === commit.hash;
        const at = Date.parse(commit.isoTime);
        const recent = Number.isFinite(at) && referenceMs - at < DAY_MS;
        return (
          <li
            key={`row-${commit.hash}`}
            className={cn(spineClass(item), stepRowMotionClass(commit.hash, settledHash))}
            style={stepRowUsesStagger(commit.hash, settledHash) ? staggerStyle(item.index) : undefined}
          >
            <button
              type="button"
              data-testid="atlas-git-history-item"
              data-stretch={item.stretch}
              {...rowProps()}
              {...firstMark(itemIndex)}
              ref={expanded ? revealSelectedRow : undefined}
              aria-expanded={expanded}
              title={t("stepSelectHint")}
              onClick={() => setSelection({ kind: "commit", hash: commit.hash })}
              className={cn("group", ROW)}
            >
              <RowMark shape={item.stretch === "shared" ? "check" : item.stretch === "commits" ? "dot" : "half"} />
              <span className="flex min-w-0 flex-col gap-px pl-1">
                <span className="flex min-w-0 items-center gap-2.5 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
                  {stepConcepts.length > 0 ? (
                    // Truncated, never wrapped, so a long name cannot change the row's height.
                    <StepConceptNames
                      concepts={stepConcepts}
                      more={(count) => t("moreSlugs", { count })}
                      recent={recent}
                      staleIds={staleIds}
                    />
                  ) : (
                    <span className="truncate" title={commit.subject}>{headline}</span>
                  )}
                </span>
                <span
                  className="truncate text-label leading-label text-[color:var(--color-text-tertiary)]"
                  title={stepConcepts.length > 0 ? why : undefined}
                >
                  {stepConcepts.length > 0
                    ? why
                    : commit.isMerge
                      ? t("track.broughtIn")
                      : names && trail
                      ? `${names} · ${trail}`
                      : names || trail || stepFileNames(commit.files, (count) => t("moreSlugs", { count })) || " "}
                </span>
              </span>
              <span className="flex flex-col items-end gap-1 pl-2.5">
                <span className="text-label whitespace-nowrap text-[color:var(--color-text-tertiary)] tabular-nums">
                  {underDay.has(itemIndex) ? clockOf(commit.isoTime, commit.relativeTime) : commit.relativeTime}
                </span>
                <FilePips files={commit.files ?? []} />
              </span>
            </button>
          </li>
        );
      })}
      {!hasCommits && history.length === 0 ? (
        <li className="flex flex-col gap-1 px-4 py-3">
          <p className="text-label text-[color:var(--color-text-tertiary)]">{t("historyEmpty")}</p>
          <p className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t("historyEmptyHint")}</p>
        </li>
      ) : hasMore ? (
        <li className="py-2 pr-4 pl-[30px]">
          <button
            type="button"
            data-testid="atlas-git-history-more"
            {...rowProps()}
            disabled={moreBusy}
            onClick={onMore}
            className={controlClass({
              shape: "row",
              size: "sm",
              tone: "muted",
              hoverInk: "strong",
              hoverSurface: "lift",
              className: "-ml-2 text-[color:var(--color-text-secondary)]",
            })}
          >
            {moreBusy ? t("historyMoreBusy") : t("historyMore")}
          </button>
        </li>
      ) : (
        <li data-testid="atlas-git-history-end" className="py-3 pr-4 pl-[30px] text-label text-[color:var(--color-text-tertiary)]">
          {t("historyEnd")}
        </li>
      )}
    </ul>
  );
}
