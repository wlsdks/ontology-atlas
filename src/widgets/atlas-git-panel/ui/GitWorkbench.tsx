import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale } from "use-intl";
import { cn } from "@/shared/lib/cn";
import type { countChangesByStatus } from "@/shared/lib/git/atlas-git-changes";
import type { AtlasGitDiffFile } from "@/shared/lib/git/atlas-git-record";
import type {
  GitChangeEntry,
  GitCommitInfo,
  GitSnapshotResult,
  GitStatusResult,
} from "@/shared/lib/git/tauri-git";
import { useViewportBelow } from "@/shared/lib/use-viewport-below";
import type { DocumentFollow } from "../lib/document-follow";
import type { GitRemoteState, RemoteAction } from "../lib/remote-state";
import { shownPendingPath } from "../lib/shown-pending-path";
import { humanizeStepSubject, stripConventionalPrefix } from "../lib/step-title";
import type { Translator } from "../lib/translator";
import type { ConceptEgo } from "../model/build-concept-ego";
import type { StateShape } from "@/shared/ui/marks/state-mark";
import { readCommitScope } from "../model/commit-scope";
import { buildTimeline, type CommitSplit } from "../model/timeline-model";
import { buildTrackModel, type StationId } from "../model/track-model";
import type { WorkbenchSelection } from "../model/use-workbench-selection";
import { describeSnapshotSubject } from "@/shared/lib/git/atlas-git-record";
import { CommitComposer, SnapshotOutcome } from "./commit-confirm";
import { CommitDetail } from "./CommitDetail";
import { DocumentHistory } from "./commit-detail/DocumentHistory";
import { DetailSection } from "./commit-detail/DetailSection";
import { ConceptEgoCard } from "./ConceptEgoCard";
import { DiscardDock } from "./DiscardDock";
import { useInlineConfirmFocus } from "./DocumentConfirmStep";
import { PendingDocumentPane, type ChangedDocument } from "./PendingDocumentPane";
import { PullScopePane } from "./PullScopePane";
import { RemoteResultLine, RemoteSetup } from "./remote-controls";
import { StepList, StepListScroller, type PendingRow } from "./StepList";
import { SyncTrack } from "./sync-track/SyncTrack";
import type { StationConcept } from "./sync-track/TrackStation";

/** The context column appears from this width, beside the timeline and the reader. */
const CONTEXT_COLUMN_MIN_PX = 1900;
const DAY_MS = 86_400_000;

export interface GitWorkbenchProps {
  t: Translator;
  vaultPath: string | null;
  status: GitStatusResult | null;
  documents: ChangedDocument[];
  otherChanges: GitChangeEntry[];
  statusCounts: ReturnType<typeof countChangesByStatus>;
  changeCount: number;
  predictedSubject: string;
  hasChanges: boolean;
  confirming: boolean;
  setConfirming: (v: boolean) => void;
  pushOptIn: boolean;
  setPushOptIn: (v: boolean) => void;
  snapshotting: boolean;
  snapshotResult: GitSnapshotResult | null;
  snapshotPushFailure: string | null;
  snapshotError: string | null;
  confirmSnapshot: () => void;
  snapshotMessage: string;
  setSnapshotMessage: (v: string) => void;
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
  onRestoreDocument: (relativePath: string, source: string, others: number) => Promise<boolean>;
  /**
   * Selects a step by hash, reading deeper into the list when it is not loaded yet, and keeps
   * following the document the jump was made from.
   */
  onJumpToCommit: (hash: string, follow: DocumentFollow) => void;
  followed: (DocumentFollow & { hash: string }) | null;
  whenOf: (isoTime: string) => string;
  restoreBusy: boolean;
  restoreNotice: string | null;
  restoreError: string | null;
  selectedPath: string | null;
  setSelectedPath: (v: string | null) => void;
  remoteOpen: boolean;
  setRemoteOpen: (v: boolean) => void;
  remoteUrl: string;
  setRemoteUrl: (v: string) => void;
  remoteRunning: boolean;
  remoteError: string | null;
  remoteNotice: string | null;
  onSetRemote: () => void;
  /**
   * Where this branch's steps can go, read by the panel: the status's answer, with an `origin`
   * that `git_set_remote` just saved counted before the status read says so.
   */
  remoteState: GitRemoteState;
  remoteBusy: null | RemoteAction;
  onRemoteAction: (kind: RemoteAction) => void;
  remoteActionNotice: string | null;
  remoteActionError: string | null;
  /** When "Check again" last read the remote, in the reader's words; `null` before one. */
  checkedAgo: string | null;
  concepts: ReadonlyMap<string, readonly { id: string; label: string; kind: string }[]>;
  /** Concepts whose code changed after their document (the map's verdict). */
  staleIds: ReadonlySet<string>;
  egoFor: (nodeId: string) => ConceptEgo | null;
  kindLabel: (kind: string) => string;
  focusedConceptId: string | null;
  setFocusedConceptId: (id: string) => void;
}

function fileName(path: string): string {
  return path.split("/").pop() ?? path;
}

function folderNameOf(path: string | null): string {
  if (!path) return "";
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.at(-1) ?? path;
}

/**
 * The workbench: the track of where the work is, then the timeline beside the selection's
 * reader, and from 1900 a context column. Writes run only from their own button's press.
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
    confirming,
    setConfirming,
    snapshotting,
    snapshotResult,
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
    staleIds,
    selectedPath,
    setSelectedPath,
  } = props;
  const locale = useLocale();
  const wide = !useViewportBelow(CONTEXT_COLUMN_MIN_PX);
  const [contextHost, setContextHost] = useState<HTMLElement | null>(null);
  const { triggerRef, initialRef, close, onKeyDown } = useInlineConfirmFocus(confirming, setConfirming, {
    busy: snapshotting,
  });

  const upstream = status?.upstream ?? null;
  const branch = status?.branch ?? null;
  const tracking = remoteState === "tracking";
  const ahead = status?.ahead ?? null;
  const behind = status?.behind ?? null;
  /*
   * Which commits read are only here: `ahead` of them with an upstream, all of them with no remote
   * at all, and unknown otherwise (a remote but no upstream, or counts git could not read).
   */
  const split: CommitSplit =
    tracking && ahead !== null ? "tracking" : remoteState === "no-remote" ? "local" : "unknown";
  const repoRoot = status?.repoRoot ?? null;
  const inSubfolder = Boolean(repoRoot && vaultPath && vaultPath !== repoRoot);
  const aheadHashes = status?.aheadHashes;
  const aheadIdsCut = status?.aheadIdsCut;
  const aheadWithoutMerges = status?.aheadWithoutMerges;
  const aheadInFolder = status?.aheadInFolder;
  const scope = useMemo(
    () =>
      readCommitScope({
        split,
        ahead,
        aheadHashes,
        aheadIdsCut,
        aheadWithoutMerges,
        aheadInFolder,
        inSubfolder,
        commits: history,
      }),
    [split, ahead, aheadHashes, aheadIdsCut, aheadWithoutMerges, aheadInFolder, inSubfolder, history],
  );
  const operation = status?.operation ?? null;
  // A write already running holds the document writes too: one write at a time.
  const writeBusy = props.restoreBusy || remoteBusy !== null || snapshotting;

  const model = buildTrackModel({
    pendingCount: changeCount,
    ahead,
    behind,
    historyCount: history.length,
    historyHasMore,
    remoteState,
    remoteBusy,
    committing: snapshotting,
    operation,
    checked: props.checkedAgo !== null,
  });

  /** Every changed file the reader can show: concept documents, then the other files. */
  const allDocuments = useMemo<ChangedDocument[]>(
    () => [...documents, ...otherChanges.map((entry) => ({ entry, label: fileName(entry.path), kind: null }))],
    [documents, otherChanges],
  );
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
  const isStale = useCallback((document: ChangedDocument) => Boolean(document.id && staleIds.has(document.id)), [staleIds]);
  const pendingRows = useMemo<PendingRow[]>(
    () =>
      allDocuments.map((document) => ({
        path: document.entry.path,
        label: document.label,
        kind: document.kind,
        status: document.entry.status,
        delta: deltaByPath.get(document.entry.path) ?? null,
        stale: isStale(document),
      })),
    [allDocuments, deltaByPath, isStale],
  );

  const items = useMemo(
    () =>
      buildTimeline({
        behind: tracking ? behind : null,
        pendingCount: allDocuments.length,
        confirming,
        commits: history,
        stretches: scope.stretches,
        split,
        hasMore: historyHasMore,
        referenceMs: historyNowMs,
        locale,
      }),
    [tracking, behind, allDocuments.length, confirming, history, scope, split, historyHasMore, historyNowMs, locale],
  );

  const pendingConcepts = useMemo<StationConcept[]>(
    () =>
      documents
        .filter((document) => document.kind)
        .map((document) => ({
          id: document.id ?? document.entry.path,
          label: document.label,
          kind: document.kind ?? "",
          recent: true,
          stale: isStale(document),
        })),
    [documents, isStale],
  );
  const unpushedConcepts = useMemo<StationConcept[]>(() => {
    const seen = new Set<string>();
    const out: StationConcept[] = [];
    for (const commit of history) {
      // A merge brings in commits made elsewhere; its concepts are not work done here.
      if (commit.isMerge || !scope.unpushed.has(commit.hash)) continue;
      const at = Date.parse(commit.isoTime);
      for (const concept of concepts.get(commit.hash) ?? []) {
        if (seen.has(concept.id)) continue;
        seen.add(concept.id);
        out.push({ ...concept, recent: Number.isFinite(at) && historyNowMs - at < DAY_MS, stale: staleIds.has(concept.id) });
      }
    }
    return out;
  }, [history, scope, concepts, historyNowMs, staleIds]);

  const currentStation: StationId | null =
    selection.kind === "pending"
      ? hasChangesStation(changeCount)
      : selection.kind === "remote"
        ? "remote"
        : scope.unpushed.has(selection.hash)
          ? "unpushed"
          : null;

  /** The stations whose section the timeline draws now: a station controls only those. */
  const drawnSections = useMemo(() => {
    const drawn = new Set<StationId>();
    for (const item of items) {
      if (item.type === "section" && (item.section === "pending" || item.section === "unpushed" || item.section === "remote")) {
        drawn.add(item.section);
      }
    }
    return drawn;
  }, [items]);

  const timelineRef = useRef<HTMLDivElement | null>(null);
  /** A station's press selects the first row of its stretch, so the detail beside it follows. */
  const selectStation = (station: StationId) => {
    if (station === "remote" && drawnSections.has("remote")) setSelection({ kind: "remote" });
    if (station === "pending" && pendingRows.length > 0) {
      setSelection({ kind: "pending" });
      setSelectedPath(pendingRows[0].path);
    }
    if (station === "unpushed") {
      const first = items.find((item) => item.type === "commit-row" && item.stretch === "unpushed");
      const commit = first?.type === "commit-row" ? history[first.index] : undefined;
      if (commit) setSelection({ kind: "commit", hash: commit.hash });
    }
    const row = timelineRef.current?.querySelector<HTMLElement>(`[data-section-first="${station}"]`);
    if (row) {
      row.focus({ preventScroll: true });
      row.scrollIntoView?.({ block: "nearest" });
      return;
    }
    timelineRef.current?.querySelector<HTMLElement>(`[data-section="${station}"]`)?.scrollIntoView?.({ block: "nearest" });
  };

  // The composer lives in the timeline; bring it into view when it opens below the fold.
  const composerRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (confirming) composerRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [confirming]);

  const settledHash = snapshotResult?.commitHash ?? null;
  const showRemoteSetup = props.remoteOpen && remoteState === "no-remote";
  const markOf = useCallback(
    (hash: string): StateShape => {
      const stretch = scope.stretchOf(hash);
      return stretch === "unpushed" ? "half" : stretch === "shared" ? "check" : "dot";
    },
    [scope],
  );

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

  const pendingNote = [
    statusCounts.added > 0 ? t("statusAdded", { count: statusCounts.added }) : null,
    statusCounts.modified > 0 ? t("statusModified", { count: statusCounts.modified }) : null,
    statusCounts.deleted > 0 ? t("statusDeleted", { count: statusCounts.deleted }) : null,
    statusCounts.renamed > 0 ? t("statusRenamed", { count: statusCounts.renamed }) : null,
  ]
    .filter(Boolean)
    .join(" · ");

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
      markOf={markOf}
      onJump={(target) => props.onJumpToCommit(target, { path: document.entry.path, lens: "concepts", conceptId: document.id ?? null })}
    />
  );

  const folderLabel = `${repoRoot && vaultPath && vaultPath.startsWith(repoRoot) && vaultPath !== repoRoot ? vaultPath.slice(repoRoot.length).replace(/^[\\/]/, "") : folderNameOf(vaultPath)}/`;

  return (
    <div
      data-testid="atlas-git-workbench"
      data-shape="decide"
      className="git-fade-in flex flex-1 flex-col lg:min-h-0"
    >
      <SyncTrack
        t={t}
        model={model}
        folderName={folderNameOf(vaultPath)}
        branch={branch}
        headShortHash={status?.headShortHash ?? null}
        upstream={upstream}
        remoteState={remoteState}
        ahead={ahead}
        behind={behind}
        pendingCount={changeCount}
        pendingConcepts={pendingConcepts}
        unpushedConcepts={unpushedConcepts}
        currentStation={currentStation}
        confirming={confirming}
        commitRef={triggerRef}
        onCommit={() => setConfirming(true)}
        onRemoteAction={(kind) => {
          // A Pull shows what it touches while it runs: the remote stretch's scope pane.
          if (kind === "pull") setSelection({ kind: "remote" });
          props.onRemoteAction(kind);
        }}
        onStation={selectStation}
        drawnSections={drawnSections}
        pushOutside={scope.outsideFolder}
        remoteOpen={props.remoteOpen}
        setRemoteOpen={props.setRemoteOpen}
        checkedAgo={props.checkedAgo}
        outsideFolder={inSubfolder}
        results={
          <>
            <RemoteResultLine notice={props.remoteActionNotice} error={props.remoteActionError} />
            <RemoteResultLine kind="restore" notice={props.restoreNotice} error={props.restoreError} />
            <SnapshotOutcome
              t={t}
              result={snapshotResult}
              error={props.snapshotError}
              fallbackCount={changeCount}
              pushFailure={props.snapshotPushFailure}
            />
          </>
        }
        showStale={pendingConcepts.some((concept) => concept.stale) || unpushedConcepts.some((concept) => concept.stale) || hasStaleInHistory(history, concepts, staleIds)}
      />
      {showRemoteSetup ? (
        <div className="mt-3 flex-none">
          <RemoteSetup
            t={t}
            remoteUrl={props.remoteUrl}
            setRemoteUrl={props.setRemoteUrl}
            remoteRunning={props.remoteRunning}
            remoteError={props.remoteError}
            remoteNotice={props.remoteNotice}
            onSubmit={props.onSetRemote}
          />
        </div>
      ) : null}

      <div
        className={cn(
          "mt-3 grid flex-1 grid-cols-1 border-t border-[color:var(--color-divider)] max-lg:content-start lg:min-h-0",
          "lg:grid-cols-[var(--git-timeline-w)_minmax(0,1fr)]",
          wide && "lg:grid-cols-[var(--git-timeline-w)_minmax(0,1fr)_var(--git-context-w)]",
        )}
      >
        <div ref={timelineRef} className="flex min-w-0 flex-col lg:min-h-0 lg:border-r lg:border-[color:var(--color-divider)]">
          <StepListScroller
            hasMore={historyHasMore}
            busy={props.historyMoreBusy}
            onMore={props.onMoreHistory}
            className="max-lg:max-h-[var(--git-evidence-stack-max)]"
          >
            <StepList
              t={t}
              items={items}
              history={history}
              hasMore={historyHasMore}
              moreBusy={props.historyMoreBusy}
              onMore={props.onMoreHistory}
              concepts={concepts}
              staleIds={staleIds}
              settledHash={settledHash}
              pendingRows={pendingRows}
              pendingNote={pendingNote}
              shownPendingPath={shownPath}
              onSelectPending={(path) => {
                setSelection({ kind: "pending" });
                setSelectedPath(path);
              }}
              selection={selection}
              setSelection={setSelection}
              upstream={upstream}
              pullBusy={remoteBusy === "pull"}
              checkedAgo={props.checkedAgo}
              referenceMs={historyNowMs}
              composer={
                <div ref={composerRef}>
                  <CommitComposer
                    t={t}
                    changeCount={changeCount}
                    predictedSubject={props.predictedSubject}
                    snapshotMessage={props.snapshotMessage}
                    setSnapshotMessage={props.setSnapshotMessage}
                    pushOptIn={props.pushOptIn}
                    setPushOptIn={props.setPushOptIn}
                    upstream={upstream}
                    remoteState={remoteState}
                    branch={branch}
                    snapshotting={snapshotting}
                    initialRef={initialRef}
                    onKeyDown={onKeyDown}
                    onCancel={close}
                    onConfirm={props.confirmSnapshot}
                  />
                </div>
              }
            />
          </StepListScroller>
        </div>

        <div
          data-testid="atlas-git-evidence"
          className="flex min-w-0 flex-col max-lg:max-h-[var(--git-evidence-stack-max)] max-lg:overflow-y-auto lg:min-h-0 lg:overflow-y-auto"
        >
          {selection.kind === "pending" ? (
            <PendingDocumentPane
              key={shownPath ?? ""}
              t={t}
              vaultPath={vaultPath}
              document={shownDocument}
              kindLabel={props.kindLabel}
              stale={shownDocument ? isStale(shownDocument) : false}
              hunks={diffFiles}
              hunksTooLarge={diffTooLarge}
              stagedOutsideCount={status?.stagedOutsideVault.length ?? 0}
              discard={(document) =>
                document.entry.status !== "added" && document.entry.status !== "renamed" ? (
                  <DiscardDock
                    t={t}
                    path={document.entry.path}
                    status={document.entry.status}
                    delta={deltaByPath.get(document.entry.path) ?? null}
                    others={Math.max(0, statusCounts.total - 1)}
                    busy={writeBusy}
                    onDiscard={(path, others) => props.onRestoreDocument(path, "HEAD", others)}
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
              checkedAgo={props.checkedAgo}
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
                  key={`${vaultPath ?? ""}:${picked.hash}:${(concepts.get(picked.hash) ?? []).length}`}
                  t={t}
                  vaultPath={vaultPath}
                  hash={picked.hash}
                  isoTime={picked.isoTime}
                  relativeTime={picked.relativeTime}
                  subject={picked.subject}
                  headline={humanizeStepSubject(t, picked.subject)}
                  concepts={concepts.get(picked.hash) ?? []}
                  files={picked.files ?? []}
                  pendingDelta={deltaByPath}
                  onRestore={(path, others) => props.onRestoreDocument(path, picked.hash, others)}
                  restoreBusy={writeBusy}
                  onJumpToCommit={props.onJumpToCommit}
                  follow={props.followed?.hash === picked.hash ? props.followed : null}
                  whenOf={props.whenOf}
                  stepTitleOf={stepTitleOf}
                  markOf={markOf}
                  stretchTag={
                    scope.stretchOf(picked.hash) === "unpushed"
                      ? { shape: "half", label: t("track.unpushedState") }
                      : scope.stretchOf(picked.hash) === "shared" && tracking
                        ? { shape: "check", label: t("track.section.shared", { upstream: upstream ?? "" }) }
                        : null
                  }
                  focusedConceptId={props.focusedConceptId}
                  setFocusedConceptId={props.setFocusedConceptId}
                  egoFor={props.egoFor}
                  kindLabel={props.kindLabel}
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
            className="flex min-w-0 flex-col overflow-y-auto border-l border-[color:var(--color-divider)] px-2 pt-1 pb-3 lg:min-h-0"
          >
            {selection.kind === "pending" && shownDocument ? (
              <>
                {shownDocument.id ? (
                  <DetailSection label={t("track.context.ego")}>
                    <ConceptEgoCard
                      ego={props.egoFor(shownDocument.id)}
                      t={t}
                      kindLabel={props.kindLabel}
                    />
                  </DetailSection>
                ) : null}
                <div className="px-4 pb-4">{pendingHistory(shownDocument)}</div>
              </>
            ) : selection.kind === "remote" ? (
              <DetailSection label={t("track.pull.whole")}>
                <p className="flex flex-col gap-1.5 text-body text-[color:var(--color-text-secondary)]">
                  {repoRoot ? <span className="truncate font-mono">{repoRoot}</span> : null}
                  {vaultPath ? <span className="truncate font-mono text-[color:var(--color-text-tertiary)]">{vaultPath}</span> : null}
                </p>
              </DetailSection>
            ) : null}
          </aside>
        ) : null}
      </div>
    </div>
  );
}

function hasChangesStation(changeCount: number): StationId | null {
  return changeCount > 0 ? "pending" : null;
}

function hasStaleInHistory(
  history: readonly GitCommitInfo[],
  concepts: ReadonlyMap<string, readonly { id: string }[]>,
  staleIds: ReadonlySet<string>,
): boolean {
  if (staleIds.size === 0) return false;
  return history.some((commit) => (concepts.get(commit.hash) ?? []).some((concept) => staleIds.has(concept.id)));
}
