import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useLocale } from "use-intl";
import { cn } from "@/shared/lib/cn";
import { FOLDED_AWAY, useFoldedList } from "@/shared/lib/navigation/use-folded-list";
import { useKeptScroll } from "@/shared/lib/navigation/use-kept-scroll";
import type { AtlasGitDiffFile } from "@/shared/lib/git/atlas-git-record";
import {
  restoreOverOf,
  type GitChangeCounts,
  type GitChangeEntry,
  type GitCommitInfo,
  type GitStatusResult,
} from "@/shared/lib/git/tauri-git";
import type { DocumentFollow } from "../lib/document-follow";
import type { GitRemoteState, RemoteAction } from "../lib/remote-state";
import { shownPendingPath } from "../lib/shown-pending-path";
import { humanizeStepSubject, stripConventionalPrefix } from "../lib/step-title";
import type { Translator } from "../lib/translator";
import type { ConceptCodeState } from "../model/use-concept-code-states";
import type { ConceptEgo } from "../model/build-concept-ego";
import { readCommitScope } from "../model/commit-scope";
import { buildTimeline, type CommitSplit } from "../model/timeline-model";
import type { RestoreSaid, UnheldQuestion } from "../model/restore-said";
import type { RestoreDocument } from "../model/use-git-restore";
import type { WorkbenchSelection } from "../model/use-workbench-selection";
import { PAGE_GROUND } from "@/shared/ui/page-ground";
import { GIT_EDGE, GIT_LIST_COLUMN } from "@/shared/ui/tokens/git-frame";
import { PageListButton } from "@/shared/ui/layout/page-list-button";
import { describeSnapshotSubject } from "@/shared/lib/git/atlas-git-record";
import type { UncommittedLines } from "./commit-detail/RestoreDock";
import { CommitDetail } from "./CommitDetail";
import { DocumentHistory } from "./commit-detail/DocumentHistory";
import { DetailSection } from "./commit-detail/DetailSection";
import { ConceptFacts } from "./ConceptFacts";
import { DiscardDock } from "./DiscardDock";
import { MergedWorktreesDoor } from "./MergedWorktreesDoor";
import { PendingDocumentPane, type ChangedDocument } from "./PendingDocumentPane";
import { PullScopePane } from "./PullScopePane";
import { RestoreResultLine } from "./RestoreResultLine";
import { StepList, StepListScroller, type PendingRow } from "./StepList";

/**
 * The reader's narrowest width beside a context column: a document line and its changed-line marks
 * still read whole. Below it the context column is not built and its parts stand in the reader.
 */
const READER_MIN_PX = 540;

/**
 * Whether the context column fits inside the page box beside the timeline and a reader of
 * `READER_MIN_PX`, measured on the columns' own grid before paint and again on every resize, so a
 * narrower box (a wider rail, a smaller window) never squeezes the reader. A column that does not
 * fit is not built rather than hidden. Without layout (a test's document) it is built.
 */
function useContextColumnFits(grid: RefObject<HTMLElement | null>, timeline: RefObject<HTMLElement | null>): boolean {
  const [fits, setFits] = useState(false);
  useLayoutEffect(() => {
    const area = grid.current;
    if (!area) return undefined;
    const settle = () => {
      if (area.clientWidth === 0) {
        setFits(true);
        return;
      }
      const lane = timeline.current?.getBoundingClientRect().width ?? area.clientWidth;
      const context = Number.parseFloat(getComputedStyle(area).getPropertyValue("--git-context-w")) || 0;
      setFits(area.clientWidth - lane - context >= READER_MIN_PX);
    };
    settle();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(settle);
    observer.observe(area);
    return () => observer.disconnect();
  }, [grid, timeline]);
  return fits;
}

export interface GitWorkbenchProps {
  t: Translator;
  vaultPath: string;
  status: GitStatusResult;
  documents: ChangedDocument[];
  otherChanges: GitChangeEntry[];
  statusCounts: GitChangeCounts;
  changeCount: number;
  selection: WorkbenchSelection;
  setSelection: (v: WorkbenchSelection) => void;
  diffFiles: AtlasGitDiffFile[];
  diffTooLarge: boolean;
  history: GitCommitInfo[];
  historyHasMore: boolean;
  historyMoreBusy: boolean;
  /** The instant the workspace was read; relative words and the last day are measured from it. */
  historyNowMs: number;
  onMoreHistory: () => void;
  onRestoreDocument: RestoreDocument;
  /**
   * Selects a step by hash, reading deeper into the list when it is not loaded yet, and keeps
   * following the document the jump was made from.
   */
  onJumpToCommit: (hash: string, follow: DocumentFollow) => void;
  followed: (DocumentFollow & { hash: string }) | null;
  whenOf: (isoTime: string) => string;
  restoreBusy: boolean;
  /** What the last Discard, Restore or Put back came to. */
  restoreSaid: RestoreSaid | null;
  /** A document whose text cannot be kept, until the person answers. */
  unheld: UnheldQuestion | null;
  onPutBack: () => void;
  selectedPath: string | null;
  setSelectedPath: (v: string | null) => void;
  /** Where this branch's commits can go, read from the status. */
  remoteState: GitRemoteState;
  /** The bar's Fetch, Pull or Push that runs now: documents wait, one write at a time. */
  remoteBusy: null | RemoteAction;
  /** When the remote was last read, in the reader's words; `null` when that is not known. */
  lastFetchMs: number | null;
  concepts: ReadonlyMap<string, readonly { id: string; label: string; kind: string }[]>;
  /** Concepts whose code changed after their document (the map's verdict). */
  codeStates: ReadonlyMap<string, ConceptCodeState>;
  egoFor: (nodeId: string) => ConceptEgo | null;
  kindLabel: (kind: string) => string;
  focusedConceptId: string | null;
  setFocusedConceptId: (id: string) => void;
  /** In the title bar: where the press that brings the timeline stands on a narrow page. */
  listSeat: HTMLElement | null;
}

function fileName(path: string): string {
  return path.split("/").pop() ?? path;
}

const PATHS_NAMED = 3;

/** The first of `paths` by name and a count of the rest. */
function namedPaths(paths: readonly string[]): string {
  const rest = paths.length - PATHS_NAMED;
  return [...paths.slice(0, PATHS_NAMED), ...(rest > 0 ? [`+${rest}`] : [])].join(", ");
}

function folderNameOf(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.at(-1) ?? path;
}

/**
 * The workbench: the timeline beside the selection's reader, and a context column where it fits. Writes run only from their own button's press.
 */
export function GitWorkbench(props: GitWorkbenchProps) {
  const {
    t,
    vaultPath,
    status,
    documents,
    otherChanges,
    statusCounts,
    changeCount,
    selection,
    setSelection,
    diffFiles,
    diffTooLarge,
    history,
    historyHasMore,
    historyNowMs,
    remoteState,
    remoteBusy,
    concepts,
    codeStates,
    selectedPath,
    setSelectedPath,
  } = props;
  const locale = useLocale();
  const [contextHost, setContextHost] = useState<HTMLElement | null>(null);
  const uncompared = status.uncompared ?? [];
  const upstream = status.upstream ?? null;
  const tracking = remoteState === "tracking";
  const { ahead, behind, repoRoot } = status;
  /*
   * Which commits read are only here: `ahead` of them with an upstream, all of them with no remote
   * at all, and unknown otherwise (a remote but no upstream, or counts git could not read).
   */
  const split: CommitSplit =
    tracking && ahead !== null ? "tracking" : remoteState === "no-remote" ? "local" : "unknown";
  const inSubfolder = Boolean(repoRoot && vaultPath !== repoRoot);
  const aheadHashes = status.aheadHashes;
  const aheadIdsCut = status.aheadIdsCut;
  const aheadWithoutMerges = status.aheadWithoutMerges;
  const aheadInFolder = status.aheadInFolder;
  const scope = useMemo(
    () =>
      readCommitScope({
        split,
        ahead,
        aheadHashes,
        aheadIdsCut,
        aheadWithoutMerges,
        aheadInFolder,
        commits: history,
      }),
    [split, ahead, aheadHashes, aheadIdsCut, aheadWithoutMerges, aheadInFolder, history],
  );
  // A write already running holds the document writes too: one write at a time.
  const writeBusy = props.restoreBusy || remoteBusy !== null;

  /** Every changed file the reader can show: concept documents, then the other files. */
  const allDocuments = useMemo<ChangedDocument[]>(
    () => [...documents, ...otherChanges.map((entry) => ({ entry, label: fileName(entry.path), kind: null }))],
    [documents, otherChanges],
  );
  const shownState = (path: string) =>
    restoreOverOf(allDocuments.find((document) => document.entry.path === path)?.entry);
  const unheldAt = (path: string, source: string) =>
    props.unheld?.path === path && props.unheld.source === source ? props.unheld.goes : null;
  const shownPath = shownPendingPath(
    allDocuments.map((document) => document.entry.path),
    selectedPath,
    diffFiles,
  );
  const shownDocument = allDocuments.find((document) => document.entry.path === shownPath) ?? null;
  const deltaByPath = useMemo(
    () => new Map(diffFiles.map((file) => [file.path, { added: file.added, removed: file.removed }])),
    [diffFiles],
  );
  // Read from the changed documents, not the diff: a diff past its ceiling carries no file at all,
  // and for a document only the index dropped it counts the committed lines, not the edits on disk.
  const uncommitted = useMemo(
    () =>
      new Map<string, UncommittedLines>(
        allDocuments.map(({ entry: { path, status, readAt } }) => {
          const delta = deltaByPath.get(path);
          const counted = delta && delta.added + delta.removed > 0 && !(status === "deleted" && readAt !== null);
          return [path, counted ? delta : "uncounted"];
        }),
      ),
    [allDocuments, deltaByPath],
  );
  const codeStateOf = useCallback((document: ChangedDocument) => (document.id ? codeStates.get(document.id) ?? null : null), [codeStates]);
  const pendingRows = useMemo<PendingRow[]>(
    () =>
      allDocuments.map((document) => ({
        path: document.entry.path,
        label: document.label,
        kind: document.kind,
        status: document.entry.status,
        delta: deltaByPath.get(document.entry.path) ?? null,
        stale: codeStateOf(document) === "stale",
      })),
    [allDocuments, deltaByPath, codeStateOf],
  );

  const items = useMemo(
    () =>
      buildTimeline({
        behind: tracking ? behind : null,
        pendingCount: allDocuments.length,
        commits: history,
        stretches: scope.stretches,
        split,
        outsideFolder: scope.outsideFolder,
        referenceMs: historyNowMs,
        locale,
      }),
    [tracking, behind, allDocuments.length, history, scope, split, historyNowMs, locale],
  );

  const timelineRef = useRef<HTMLDivElement | null>(null);
  const columnsRef = useRef<HTMLDivElement | null>(null);
  const list = useFoldedList(selection.kind !== "pending" || shownDocument !== null, "[data-row-index]");
  const timelineId = useId();
  const wide = useContextColumnFits(columnsRef, timelineRef);
  const evidence = useKeptScroll(`${vaultPath}:git:evidence:${selection.kind === "commit" ? selection.hash : selection.kind === "pending" ? shownPath : "remote"}`);
  /*
   * A step named by what it changed, for a document's history rows: its concepts, then the
   * documents an automatic subject names, then the person's sentence without its code.
   */
  const stepTitleOf = (commit: GitCommitInfo): string => {
    const stepConcepts = concepts.get(commit.hash) ?? [];
    const more = (count: number) => t("moreSlugs", { count });
    if (stepConcepts.length > 0) {
      const names = stepConcepts.slice(0, 2).map((concept) => concept.label).join(", ");
      return stepConcepts.length > 2 ? `${names} ${more(stepConcepts.length - 2)}` : names;
    }
    const summary = describeSnapshotSubject(commit.subject);
    if (summary.matched) {
      const names = summary.slugs.map((slug) => slug.split("/").pop() ?? slug).join(", ");
      if (names) return summary.overflow > 0 ? `${names} ${more(summary.overflow)}` : names;
      return humanizeStepSubject(t, commit.subject) ?? commit.subject;
    }
    return stripConventionalPrefix(commit.subject);
  };

  const pendingHistory = (document: ChangedDocument) => (
    <DocumentHistory
      key={document.entry.path}
      t={t}
      vaultPath={vaultPath}
      path={document.entry.path}
      currentHash=""
      changedHere={false}
      whenOf={props.whenOf}
      stepTitleOf={stepTitleOf}
      onJump={(target) => props.onJumpToCommit(target, { path: document.entry.path, lens: "concepts", conceptId: document.id ?? null })}
    />
  );

  const folderLabel = `${repoRoot && vaultPath.startsWith(repoRoot) && vaultPath !== repoRoot ? vaultPath.slice(repoRoot.length).replace(/^[\\/]/, "") : folderNameOf(vaultPath)}/`;

  return (
    <div
      data-testid="atlas-git-workbench"
      data-shape="decide"
      className="git-fade-in flex flex-1 flex-col min-h-0"
    >
      {props.listSeat ? createPortal(
        <PageListButton list={list} controls={timelineId} name="commits" count={historyHasMore ? `${history.length}+` : history.length} />,
        props.listSeat,
      ) : null}
      <div
        ref={columnsRef}
        className={cn("flex min-h-0 flex-1 @max-fold/page:flex-col @max-fold/page:pt-(--page-toolbar-height)", GIT_EDGE)}
      >
        <div
          ref={timelineRef}
          id={timelineId}
          onClickCapture={list.onClickCapture}
          className={cn(GIT_LIST_COLUMN, "min-h-0 @fold/page:pt-(--page-toolbar-height) @max-fold/page:flex-1", !list.isShown && FOLDED_AWAY)}
        >
          <MergedWorktreesDoor t={t} vaultPath={vaultPath} />
          <StepListScroller
            scrollKey={`${vaultPath}:git:steps`}
            hasMore={historyHasMore}
            busy={props.historyMoreBusy}
            onMore={props.onMoreHistory}
          >
            <StepList
              t={t}
              items={items}
              history={history}
              hasMore={historyHasMore}
              moreBusy={props.historyMoreBusy}
              onMore={props.onMoreHistory}
              concepts={concepts}
              codeStates={codeStates}
              pendingRows={pendingRows}
              shownPendingPath={shownPath}
              onSelectPending={(path) => {
                setSelection({ kind: "pending" });
                setSelectedPath(path);
              }}
              selection={selection}
              setSelection={setSelection}
              upstream={upstream}
              pullBusy={remoteBusy === "pull"}
            />
          </StepListScroller>
        </div>

        {/* What the last act came to stands over the list too, where only one of the two has room. */}
        <div
          className={cn(
            "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-tl-card @max-fold/page:rounded-none @max-fold/page:px-5",
            PAGE_GROUND,
            list.isShown && "@max-fold/page:order-first @max-fold/page:flex-none",
          )}
        >
          <div className="flex flex-none flex-col gap-1 bg-[color:var(--color-overlay-2)] px-5 py-3 empty:hidden">
            <RestoreResultLine vaultPath={vaultPath} said={props.restoreSaid} busy={writeBusy} onPutBack={props.onPutBack} />
            {uncompared.length > 0 ? (
              <p data-testid="atlas-git-uncompared" className="wrap-anywhere text-pretty text-label leading-label text-[color:var(--color-text-tertiary)]">
                {t("uncomparedNotice", { count: uncompared.length, paths: namedPaths(uncompared) })}
              </p>
            ) : null}
          </div>
          <div className={cn("flex min-h-0 flex-1", list.isShown && FOLDED_AWAY)}>
            <div
              ref={evidence}
              data-testid="atlas-git-evidence"
              className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
            >
              {selection.kind === "pending" ? (
                <PendingDocumentPane
                  key={shownPath ?? ""}
                  t={t}
                  vaultPath={vaultPath}
                  document={shownDocument}
                  kindLabel={props.kindLabel}
                  codeState={shownDocument ? codeStateOf(shownDocument) : null}
                  hunks={diffFiles}
                  hunksTooLarge={diffTooLarge}
                  stagedOutsideCount={status.stagedOutsideVault.length}
                  discard={(document) =>
                    document.entry.status !== "added" && document.entry.status !== "renamed" ? (
                      <DiscardDock
                        t={t}
                        path={document.entry.path}
                        onDisk={document.entry.readAt !== null}
                        lines={uncommitted.get(document.entry.path) ?? "uncounted"}
                        others={Math.max(0, statusCounts.total - 1)}
                        unheld={unheldAt(document.entry.path, "HEAD")}
                        busy={writeBusy}
                        onDiscard={(path, others) => props.onRestoreDocument(path, "HEAD", others, shownState(path))}
                      />
                    ) : null
                  }
                />
              ) : selection.kind === "remote" ? (
                <PullScopePane
                  t={t}
                  upstream={upstream ?? ""}
                  behind={behind ?? 0}
                  pulling={remoteBusy === "pull"}
                  lastFetchMs={props.lastFetchMs}
                  folderLabel={folderLabel}
                  outsideFolder={inSubfolder}
                  documents={allDocuments.map((document) => ({ path: document.entry.path, label: document.label, kind: document.kind }))}
                  pendingCount={changeCount}
                  ahead={ahead ?? 0}
                />
              ) : (
                (() => {
                  const picked = history.find((c) => c.hash === selection.hash);
                  if (!picked) return null;
                  return (
                    <CommitDetail
                      key={`${vaultPath}:${picked.hash}:${(concepts.get(picked.hash) ?? []).length}`}
                      t={t}
                      vaultPath={vaultPath}
                      hash={picked.hash}
                      isoTime={picked.isoTime}
                      relativeTime={picked.relativeTime}
                      subject={picked.subject}
                      headline={humanizeStepSubject(t, picked.subject)}
                      concepts={concepts.get(picked.hash) ?? []}
                      files={picked.files ?? []}
                      uncommitted={uncommitted}
                      onRestore={(path, others) => props.onRestoreDocument(path, picked.hash, others, shownState(path))}
                      unheldOf={(path) => unheldAt(path, picked.hash)}
                      restoreBusy={writeBusy}
                      onJumpToCommit={props.onJumpToCommit}
                      follow={props.followed?.hash === picked.hash ? props.followed : null}
                      whenOf={props.whenOf}
                      stepTitleOf={stepTitleOf}
                      stretchLabel={
                        scope.stretchOf(picked.hash) === "unpushed"
                          ? t("track.unpushedState")
                          : scope.stretchOf(picked.hash) === "shared" && tracking
                            ? t("track.section.shared", { upstream: upstream ?? "" })
                            : null
                      }
                      focusedConceptId={props.focusedConceptId}
                      setFocusedConceptId={props.setFocusedConceptId}
                      egoFor={props.egoFor}
                      contextHost={wide ? contextHost : null}
                    />
                  );
                })()
              )}
            </div>

            {wide ? (
              <aside
                ref={setContextHost}
                data-testid="atlas-git-context"
                className="flex min-h-0 w-(--git-context-w) shrink-0 flex-col overflow-y-auto empty:hidden border-l border-[color:var(--color-divider)] pt-1 pb-3"
              >
                {selection.kind === "pending" && shownDocument ? (
                  <>
                    {shownDocument.id ? (
                      <DetailSection label={t("track.context.ego")}>
                        <ConceptFacts ego={props.egoFor(shownDocument.id)} t={t} />
                      </DetailSection>
                    ) : null}
                    <div className="px-5 pb-4">{pendingHistory(shownDocument)}</div>
                  </>
                ) : selection.kind === "remote" ? (
                  <DetailSection label={t("track.pull.whole")}>
                    <p className="flex flex-col gap-1.5 text-body text-[color:var(--color-text-secondary)]">
                      {repoRoot ? <span className="truncate font-mono">{repoRoot}</span> : null}
                      <span className="truncate font-mono text-[color:var(--color-text-tertiary)]">{vaultPath}</span>
                    </p>
                  </DetailSection>
                ) : null}
              </aside>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
