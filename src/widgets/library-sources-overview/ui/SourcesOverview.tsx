import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useLocale, useTranslations } from "use-intl";

import { VAULT_SOURCES_DIR, type LibrarySourceRow, type LibraryWikiPage } from "@/entities/docs-vault";
import { useLibraryAnswer, type LibraryUiModel } from "@/features/library";
import { useArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory";
import type { LibraryQuestion, TableColumn, TableGrouping, TableRow, TableSort } from "@/shared/lib/open-vault/library-protocol";
import { askOpenVaultLibrary } from "@/shared/lib/open-vault/tauri-open-vault-library";
import { usePrefersReducedMotion } from "@/shared/lib/render-timing/use-prefers-reduced-motion";
import { SegmentedControl } from "@/shared/ui/fields/segmented-control";

import { selectRecentPages } from "../model/recent-pages";
import { drawnSourceShare, formatSourceShare, sourceShare } from "../model/share";
import { SOURCE_STATE_ORDER } from "../model/source-states";
import type { SourcePick } from "../model/source-pick";
import { DEFAULT_SOURCE_SORT, nextSourceSort } from "../model/table-rows";
import { NextPanel, PANEL_LIST_ROWS } from "./NextPanel";
import { RecentlyWritten } from "./RecentlyWritten";
import { SourceStateBar } from "./SourceStateBar";
import { SourcesTable, type SourcesTableColumn, type SourcesTableRowView } from "./SourcesTable";
import { useHeldRowOrder } from "./use-held-row-order";
import { usePickClearing } from "./use-pick-clearing";
import { useTableFit } from "./use-table-fit";
import { holdFor } from "@/shared/lib/scheduling/delays";

/** What the band's write button sends next and what is in flight (`ContinueBatch` on the page). */
export interface SourcesNextBatch {
  /** Sources the next press names, in list order. */
  next: readonly LibrarySourceRow[];
  /** Paths the request in flight named; empty while none runs. */
  running: ReadonlySet<string>;
  /** Waiting sources after the next press, or after the request in flight. */
  rest: number;
}

const DAY_MS = 86_400_000;
/** Rows mounted this soon after the widget count up from an empty bar, as a first arrival. */
const ARRIVAL_WINDOW_MS = 800;

function subscribeToDay(onChange: () => void): () => void {
  const id = setInterval(onChange, 60_000);
  return () => clearInterval(id);
}

/** Today's local day number, held still all day. */
function localToday(): number {
  const now = new Date();
  return Math.floor((now.getTime() - now.getTimezoneOffset() * 60_000) / DAY_MS);
}

const NO_ROWS: readonly TableRow[] = [];

/** Folders whose bars already filled from empty this session; a later visit draws them at once. */
const arrived = new Set<string>();

/**
 * Library, Sources home under the band: where the pile stands by folder or file type, the pages
 * written last, and what the write button sends next. Rust counts, folds and orders the rows
 * (`src-tauri/crates/folder-answers/src/library/sources_table.rs`); this draws them. Rows arrive as the first files are counted and fill
 * in place; they hold their order while a batch runs and re-sort, gliding, when it ends or a header
 * is pressed.
 */
export function SourcesOverview({
  scope,
  asked,
  sources,
  pages,
  batch,
  needsAgent,
  readingCount,
  pick,
  onPick,
  onOpenPage,
  onOpenSource,
}: {
  /** The open folder; the bars fill from empty only on its first arrival this session. */
  scope: string;
  /** The answer `sources` are of, which the table is asked beside. */
  asked: LibraryUiModel["asked"];
  sources: readonly LibrarySourceRow[];
  pages: readonly LibraryWikiPage[];
  batch: SourcesNextBatch;
  /** This computer has no coding agent to write the batch. */
  needsAgent: boolean;
  /** Sources counted so far while the folder is still being read; null once it is read. */
  readingCount: number | null;
  pick: SourcePick | null;
  onPick: (pick: SourcePick | null) => void;
  onOpenPage: (slug: string) => void;
  onOpenSource: (path: string) => void;
}) {
  const t = useTranslations("library");
  const locale = useLocale();
  const reduced = usePrefersReducedMotion();
  const today = useSyncExternalStore(subscribeToDay, localToday, localToday);
  const grouped = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const [arrivalOpen, setArrivalOpen] = useState(() => !arrived.has(scope));
  useEffect(() => {
    arrived.add(scope);
    const id = holdFor(() => setArrivalOpen(false), ARRIVAL_WINDOW_MS);
    return () => id();
  }, [scope]);

  const [chosen, setChosen] = useArrivalMemory<TableGrouping | null>(`${scope}:sources-grouping`, null);
  const [sort, setSort] = useArrivalMemory<TableSort>(`${scope}:sources-sort`, DEFAULT_SOURCE_SORT);
  const running = batch.running.size > 0;
  const runningKey = [...batch.running].sort().join("\n");
  const hasReadAll = readingCount === null;
  const question = useMemo<Extract<LibraryQuestion, { asks: "sources-table" }>>(
    () => ({
      asks: "sources-table",
      grouping: chosen,
      hasReadAll,
      writing: runningKey === "" ? [] : runningKey.split("\n"),
      sort,
      pick: pick && { grouping: pick.grouping, keys: pick.keys },
      waitingNamed: PANEL_LIST_ROWS,
    }),
    // A page dated today is the newest only on its day, so the day asks again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chosen, pick, hasReadAll, runningKey, sort, today],
  );
  const { held, isCurrent } = useLibraryAnswer(asked, question);
  const table = held?.reply ?? null;
  const grouping = table?.grouping ?? chosen ?? "folder";
  const rows = table?.rows ?? NO_ROWS;
  const writingKeys = useMemo(() => new Set(table?.writing), [table]);

  // Rows are still arriving while the folder is read or its first count is not complete.
  const arriving = readingCount !== null || table === null;
  const ordered = useHeldRowOrder({ rows, sort: held?.question.sort ?? sort, grouping, isCurrent, arriving, running });

  const shareText = useCallback(
    (withPage: number, total: number) => (drawn: number, settled: boolean) => {
      const final = sourceShare(withPage, total);
      return formatSourceShare(settled ? final : drawnSourceShare(drawn, final), t);
    },
    [t],
  );
  const dayText = useCallback(
    (day: number) => (day >= today ? t("sourcesHome.day.today") : t("sourcesHome.day.ago", { count: today - day })),
    [t, today],
  );
  const splitTitle = useCallback(
    (row: TableRow) =>
      SOURCE_STATE_ORDER.map((state, i) => ({ state, count: row.byState[i] ?? 0 }))
        .filter(({ count }) => count > 0)
        .map(({ state, count }) => `${t(`sources.state.${state}.label`)} ${grouped.format(count)}`)
        .join(" · "),
    [grouped, t],
  );

  const nameOf = useCallback(
    (row: TableRow): { name: string; fullName: string; sub: string | null } => {
      if (row.alike) {
        const range = t("sourcesHome.alike.range", { first: row.alike.first, last: row.alike.last });
        return { name: t("sourcesHome.alike.row", { count: row.alike.count }), fullName: range, sub: range };
      }
      if (row.kind === "root") return { name: VAULT_SOURCES_DIR, fullName: t("sourcesHome.topLevel"), sub: null };
      if (row.kind === "type") {
        const name = row.name ? row.name.toUpperCase() : t("sources.noFormat");
        return { name, fullName: name, sub: null };
      }
      return { name: row.name, fullName: row.name, sub: null };
    },
    [t],
  );

  // Called only for the rows the table mounts.
  const viewOf = (row: TableRow): SourcesTableRowView => {
    const label = nameOf(row);
    const withPage = row.byState[0];
    return {
      row,
      ...label,
      icon: row.kind === "type" ? "file" : "folder",
      writing: !row.alike && writingKeys.has(row.key),
      writingTitle: t("sourcesHome.writing"),
      aria: t("sourcesHome.rowAria", { name: label.fullName === label.name ? label.name : `${label.name} ${label.fullName}`, total: row.total, withPage, waiting: row.waiting }),
      total: grouped.format(row.total),
      waiting: grouped.format(row.waiting),
      latest: row.latestDay !== null ? dayText(row.latestDay) : withPage > 0 ? t("sourcesHome.day.undated") : t("sourcesHome.day.none"),
      bar: (
        <SourceStateBar
          byState={row.byState}
          total={row.total}
          reduced={reduced}
          fromZero={!reduced && arrivalOpen}
          title={splitTitle(row)}
          shareText={shareText(withPage, row.total)}
        />
      ),
    };
  };

  const columns: SourcesTableColumn[] = [
    { column: "name", label: t(grouping === "folder" ? "sourcesHome.column.folder" : "sourcesHome.column.type"), align: "start" },
    { column: "sources", label: t("sourcesHome.column.sources"), align: "end" },
    { column: "withPage", label: t("sourcesHome.column.withPage"), align: "start" },
    { column: "waiting", label: t("sourcesHome.column.waiting"), align: "end" },
    { column: "latest", label: t("sourcesHome.column.latest"), align: "end", wideOnly: true },
  ];

  // A pick's row and files stand only once the answer is about that pick.
  const pickAnswer = held?.question.pick && held.question.pick.keys === pick?.keys ? table?.picked ?? null : null;
  const picked = pickAnswer?.row ? rows.find((row) => row.key === pickAnswer.row) ?? null : null;
  const press = useCallback(
    (row: TableRow) => {
      if (picked?.key === row.key) {
        onPick(null);
        return;
      }
      // An alike row is named by the range of folders it holds, which is what the pick narrows to.
      const label = nameOf(row);
      const pickOf = (keys: string[]) => onPick({ grouping, keys, name: row.alike ? label.fullName : label.name });
      if (!row.alike) {
        pickOf([row.key]);
        return;
      }
      if (!asked || !held) return;
      const { asks: _asks, ...drawn } = held.question;
      void askOpenVaultLibrary(asked.at, asked.language, { asks: "folders-alike", key: row.key, table: drawn }).then(
        ({ keys }) => { if (keys.length > 0) pickOf(keys); },
        // The folder moved under the press; the row redraws and takes the next one.
        () => undefined,
      );
    },
    [asked, grouping, held, nameOf, onPick, picked],
  );

  const gone = usePickClearing({
    pick,
    onPick,
    isGone: isCurrent && readingCount === null && (pickAnswer?.isGone ?? false),
  });

  const { columnRef, toolbarRef, tailRef, availablePx } = useTableFit();

  const recent = useMemo(() => selectRecentPages(pages, today), [pages, today]);
  const action = t("progress.continue", { count: Math.max(1, batch.next.length) });

  const totalWaiting = rows.reduce((sum, row) => sum + row.waiting, 0);
  const alike = ordered.find((row) => row.alike)?.alike;
  const meta =
    table === null
      ? null
      : grouping === "type"
        ? t("sourcesHome.metaType", { groups: table.types, sources: sources.length })
        : alike
          ? t("sourcesHome.alike.meta", { folders: table.folders, count: alike.count })
          : t("sourcesHome.meta", { folders: table.folders, sources: sources.length });

  const sourceByPath = useMemo(() => new Map(sources.map((row) => [row.path, row] as const)), [sources]);
  const pickedFiles = (pickAnswer?.waiting ?? []).flatMap((path) => sourceByPath.get(path) ?? []);

  const panel = picked ? (
    <NextPanel
      title={t("sourcesHome.panel.waitingTitle")}
      heading={
        <div className="mt-2 flex flex-col gap-2">
          <p className="truncate text-body-lg font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">{nameOf(picked).name}</p>
          <SourceStateBar
            byState={picked.byState}
            total={picked.total}
            reduced={reduced}
            fromZero={false}
            title={splitTitle(picked)}
            shareText={shareText(picked.byState[0] ?? 0, picked.total)}
            className="text-body"
          />
        </div>
      }
      lead={picked.waiting === 0 ? t("sourcesHome.panel.nextEmpty") : splitTitle(picked)}
      privacy={null}
      files={pickedFiles}
      running={batch.running}
      reserveRows={0}
      foot={(picked.byState[4] ?? 0) > 0 ? t("sourcesHome.panel.unreadable", { count: picked.byState[4] ?? 0 }) : null}
      clear={{ label: t("sourcesHome.panel.clear"), onClear: () => onPick(null) }}
      onOpenSource={onOpenSource}
      t={t}
    />
  ) : totalWaiting === 0 && !arriving && !gone ? (
    // The band above has said that nothing is left to write.
    null
  ) : (
    <NextPanel
      title={t("sourcesHome.panel.nextTitle")}
      heading={gone ? <p data-testid="sources-pick-gone" className="mt-2 text-body leading-body text-[color:var(--color-text-tertiary)]">{t("sourcesHome.pickGone", { folder: gone })}</p> : null}
      lead={
        totalWaiting === 0 && !arriving
          ? t("sourcesHome.panel.nextEmpty")
          : running
              ? t("sourcesHome.panel.leadRunning", { count: batch.next.length + batch.rest })
              : needsAgent
                ? t("sourcesHome.panel.leadNeedsAgent")
                : t("sourcesHome.panel.lead", { action })
      }
      privacy={totalWaiting > 0 ? t("sourcesHome.panel.privacy") : null}
      files={batch.next}
      running={batch.running}
      reserveRows={batch.next.length > 0 ? 0 : Math.min(PANEL_LIST_ROWS, totalWaiting)}
      foot={batch.rest > 0 ? t("progress.batchRest", { count: batch.rest }) : null}
      clear={null}
      onOpenSource={onOpenSource}
      t={t}
    />
  );

  return (
    // Below 60rem (a 1440 window with the conversation open) the panel stands above the table, which keeps the pane's height.
    <div className="@container/overview flex min-h-0 min-w-0 flex-1">
    <section
      aria-label={t("sourcesHome.aria")}
      data-testid="sources-overview"
      className="flex min-h-0 min-w-0 flex-1 gap-7 px-10 py-6 @max-[60rem]/overview:flex-col @max-[60rem]/overview:overflow-y-auto @max-[40rem]/overview:px-5"
    >
      {/* The column is a size container, so its own flex must not ride the query: a stale `flex-none`
          after a resize collapsed it to 0px. Stacked, it only gains a floor of the pane's height. */}
      <div ref={columnRef} className="@container flex min-h-0 min-w-0 flex-1 flex-col @max-[60rem]/overview:min-h-full">
        <div ref={toolbarRef} className="flex flex-none items-center gap-3.5 pb-3">
          <SegmentedControl
            ariaLabel={t("sourcesHome.groupBy.label")}
            value={chosen ?? grouping}
            onChange={setChosen}
            options={[
              { value: "folder", label: t("sourcesHome.groupBy.folder"), testId: "sources-group-folder" },
              { value: "type", label: t("sourcesHome.groupBy.type"), testId: "sources-group-type" },
            ]}
          />
          {/* While the folder is still being read, the count so far takes the meta's place, so nothing moves when it ends. */}
          <span data-testid={readingCount !== null ? "sources-reading" : "sources-meta"} className="min-w-0 flex-1 truncate text-right text-body tabular-nums text-[color:var(--color-text-tertiary)]">
            {readingCount !== null ? t("sourcesHome.reading", { count: readingCount }) : meta}
          </span>
        </div>
        {/* A switch of grouping cross-fades the table and returns its scroll to the top. */}
        <div key={grouping} className="motion-swap-in flex min-h-0 flex-none flex-col">
        <SourcesTable
          rows={ordered}
          viewOf={viewOf}
          columns={columns}
          sort={sort}
          onSort={(column: TableColumn) => setSort(nextSourceSort(sort, column))}
          sortTitle={(column) => t("sourcesHome.sortBy", { column })}
          pickedKey={picked?.key ?? null}
          onPress={press}
          availablePx={availablePx}
          moreText={(count) => t(grouping === "type" ? "sourcesHome.moreType" : "sourcesHome.more", { count })}
          reduced={reduced}
          holdFit={readingCount !== null}
          label={t("sourcesHome.aria")}
        />
        </div>
        <div ref={tailRef} className="flex-none">
          <RecentlyWritten
            recent={recent}
            dayText={dayText}
            sourceExists={(path) => sourceByPath.has(path)}
            onOpenPage={onOpenPage}
            firstStep={running ? null : action}
            needsAgent={needsAgent}
            reserve={recent.pages.length > 0 || readingCount !== null}
            t={t}
          />
        </div>
      </div>
      {panel}
    </section>
    </div>
  );
}
