import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useFormatter } from "use-intl";
import { useRovingRows } from "@/shared/lib/list-rows/use-roving-rows";
import { describeSnapshotSubject } from "@/shared/lib/git/atlas-git-record";
import type { GitCommitInfo } from "@/shared/lib/git/tauri-git";
import { controlClass } from "@/shared/ui";
import { StateMark, type StateShape } from "@/shared/ui/marks/state-mark";
import { cn } from "@/shared/lib/cn";
import { useKeptScroll } from "@/shared/lib/navigation/use-kept-scroll";
import { stepRowMotionClass, stepRowUsesStagger } from "../lib/step-row-motion";
import { humanizeStepSubject, stepFileNames, stripConventionalPrefix } from "../lib/step-title";
import type { Translator } from "../lib/translator";
import type { TimelineItem, TimelineSection } from "../model/timeline-model";
import type { StationId } from "../model/track-model";
import type { WorkbenchSelection } from "../model/use-workbench-selection";
import { ConceptGlyph } from "./ConceptGlyph";
import { LineDelta } from "./LineDelta";
import { documentStatusKey } from "./PendingDocumentPane";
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
  staleIds,
  staleLabel,
}: {
  concepts: readonly { id: string; label: string; kind: string }[];
  more: (count: number) => string;
  staleIds: ReadonlySet<string>;
  staleLabel: string;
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
    <span ref={ref} className="flex min-w-0 flex-1 items-baseline gap-2.5">
      {concepts.slice(0, slots).map((concept) => (
        <span key={concept.id} className="inline-flex min-w-0 shrink items-baseline gap-[7px]">
          <span className="self-center">
            <ConceptGlyph kind={concept.kind} size={13} stale={staleIds.has(concept.id)} staleLabel={staleLabel} />
          </span>
          <span className="truncate" title={concept.label} data-step-concept-name="">{concept.label}</span>
        </span>
      ))}
      {concepts.length > slots ? (
        <span
          className="shrink-0 text-label font-normal text-[color:var(--color-text-tertiary)]"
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
  scrollKey,
  className,
  children,
}: {
  hasMore: boolean;
  busy: boolean;
  onMore: () => void;
  /** Names the list, so a person who leaves Git finds it where they left it; `null` keeps nothing. */
  scrollKey: string | null;
  className?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const kept = useKeptScroll(scrollKey, ref);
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
      ref={kept}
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

/**
 * One row of the timeline. Its first column stays empty, so every name starts on the line the
 * section headings' words start on; the heading's mark says where the rows live.
 */
const ROW =
  "relative grid w-full min-h-12 grid-cols-[22px_minmax(0,1fr)_auto] items-start border-l-2 border-l-transparent py-[5px] pr-3.5 pl-1.5 text-left transition-colors hover:bg-[color:var(--color-overlay-1)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)] aria-[current=true]:border-l-[color:var(--color-indigo-brand)] aria-[current=true]:bg-[color:var(--color-overlay-2)] aria-expanded:border-l-[color:var(--color-indigo-brand)] aria-expanded:bg-[color:var(--color-overlay-2)]";
const ROW_NAME =
  "col-start-2 row-start-1 flex min-w-0 items-baseline gap-[7px] text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]";
/** Second lines and times step up one ink on a selected row's fill, to stay above 7:1. */
const ROW_QUIET =
  "text-label text-[color:var(--color-text-tertiary)] group-aria-[current=true]:text-[color:var(--color-text-secondary)] group-aria-expanded:text-[color:var(--color-text-secondary)]";
const ROW_WHY = cn("col-start-2 row-start-2 truncate leading-label", ROW_QUIET);
const ROW_END = cn("col-start-3 row-start-1 pl-2.5 leading-body-lg whitespace-nowrap tabular-nums", ROW_QUIET);

const SECTION_SHAPE: Readonly<Record<TimelineSection, StateShape>> = {
  remote: "diamond",
  pending: "hollow",
  unpushed: "half",
  shared: "check",
  commits: "dot",
};

const STATION_OF: Partial<Record<TimelineSection, StationId>> = {
  remote: "remote",
  pending: "pending",
  unpushed: "unpushed",
};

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
  shownPendingPath,
  onSelectPending,
  selection,
  setSelection,
  upstream,
  pullBusy,
  composer,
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
  shownPendingPath: string | null;
  onSelectPending: (path: string) => void;
  selection: WorkbenchSelection;
  setSelection: (v: WorkbenchSelection) => void;
  upstream: string | null;
  pullBusy: boolean;
  composer: React.ReactNode;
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
  const staleLabel = t("track.reader.stale");

  const sectionHead = (section: TimelineSection) => {
    const label =
      section === "remote"
        ? t("track.remoteOnlyState")
        : section === "pending"
          ? t("track.section.pending")
          : section === "unpushed"
            ? t("track.unpushedState")
            : section === "commits"
              ? t("track.section.commits")
              : t("track.section.shared", { upstream: upstream ?? "" });
    const station = STATION_OF[section];
    return (
      <li
        key={`section-${section}`}
        id={station ? timelineSectionId(station) : undefined}
        data-testid="atlas-git-section"
        data-section={section}
        className="grid h-[30px] grid-cols-[22px_minmax(0,1fr)] items-center pt-1.5 pr-3.5 pl-2"
      >
        <span aria-hidden className="flex items-center">
          <StateMark shape={SECTION_SHAPE[section]} />
        </span>
        <h3 className="truncate text-label leading-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)]">
          {label}
        </h3>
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
      } else if (item.type !== "composer" && item.type !== "outside-row") {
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
          return sectionHead(item.section);
        }
        if (item.type === "day") {
          return (
            <li
              key={`day-${item.bucket.key}`}
              aria-hidden
              className="pt-2 pr-4 pb-0.5 pl-[30px] text-label leading-label text-[color:var(--color-text-tertiary)]"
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
            <li key="remote-row">
              <button
                type="button"
                data-testid="atlas-git-behind-row"
                {...rowProps()}
                {...firstMark(itemIndex)}
                aria-label={t("track.pull.title", { count: item.behind })}
                aria-current={selected ? "true" : undefined}
                onClick={() => setSelection({ kind: "remote" })}
                className={cn("group", ROW, "min-h-9 items-center")}
              >
                <span className="col-start-2 truncate text-body leading-body text-[color:var(--color-text-secondary)]">
                  {pullBusy ? t("track.pulling") : t("track.row.remoteNote")}
                </span>
              </button>
            </li>
          );
        }
        if (item.type === "outside-row") {
          // A fact, not a row to open: the folder's history holds none of these commits.
          return (
            <li
              key="outside-row"
              data-testid="atlas-git-outside-row"
              className="grid min-h-9 grid-cols-[22px_minmax(0,1fr)] items-center border-l-2 border-l-transparent py-[5px] pr-3.5 pl-1.5"
            >
              {/* Wraps rather than cuts: the sentence is the whole fact. */}
              <span className="col-start-2 min-w-0 text-body leading-body text-[color:var(--color-text-secondary)]">
                {t("track.row.outside", { count: item.count })}
              </span>
            </li>
          );
        }
        if (item.type === "pending-row") {
          const row = pendingRows[item.index];
          if (!row) return null;
          const selected = selection.kind === "pending" && shownPendingPath === row.path;
          return (
            <li key={`pending-${row.path}`}>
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
                <span className={ROW_NAME}>
                  {row.kind ? (
                    <span className="self-center">
                      <ConceptGlyph kind={row.kind} size={13} stale={row.stale} staleLabel={staleLabel} />
                    </span>
                  ) : null}
                  <span className={cn("truncate", !row.kind && "font-mono text-body")}>{row.label}</span>
                </span>
                <span className={ROW_WHY}>
                  {t(documentStatusKey(row.status, row.kind !== null))} · <span className="font-mono">{row.path}</span>
                </span>
                <span className="col-start-3 row-start-1 pl-2.5 leading-body-lg">
                  <LineDelta delta={row.delta} />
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
        return (
          <li
            key={`row-${commit.hash}`}
            className={stepRowMotionClass(commit.hash, settledHash)}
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
              <span className={ROW_NAME}>
                {stepConcepts.length > 0 ? (
                  // Truncated, never wrapped, so a long name cannot change the row's height.
                  <StepConceptNames
                    concepts={stepConcepts}
                    more={(count) => t("moreSlugs", { count })}
                    staleIds={staleIds}
                    staleLabel={staleLabel}
                  />
                ) : (
                  <span className="truncate" title={commit.subject}>{headline}</span>
                )}
              </span>
              <span className={ROW_WHY} title={stepConcepts.length > 0 ? why : undefined}>
                {stepConcepts.length > 0
                  ? why
                  : commit.isMerge
                    ? t("track.broughtIn")
                    : names && trail
                    ? `${names} · ${trail}`
                    : names || trail || stepFileNames(commit.files, (count) => t("moreSlugs", { count })) || " "}
              </span>
              <span className={ROW_END}>
                {underDay.has(itemIndex) ? clockOf(commit.isoTime, commit.relativeTime) : commit.relativeTime}
              </span>
            </button>
          </li>
        );
      })}
      {!hasCommits && history.length === 0 ? (
        <li className="flex flex-col gap-1 px-4 py-3">
          <p className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t("historyEmpty")}</p>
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
        <li
          data-testid="atlas-git-history-end"
          className="py-3 pr-4 pl-[30px] text-label leading-label text-[color:var(--color-text-tertiary)]"
        >
          {t("historyEnd")}
        </li>
      )}
    </ul>
  );
}
