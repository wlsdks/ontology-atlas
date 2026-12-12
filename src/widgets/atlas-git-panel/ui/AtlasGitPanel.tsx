import { useCallback, useMemo } from "react";
import { useFormatter, useTranslations } from "use-intl";
import { countChangesByStatus, formatSnapshotSummary } from "@/shared/lib/git/atlas-git-changes";
import { describeChangePath, parseUnifiedDiff, splitConceptChanges } from "@/shared/lib/git/atlas-git-record";
import { useHydrated } from "@/shared/lib/render-timing/use-hydrated";
import { useNativeErrorLookup } from "@/shared/lib/desktop-shell/use-native-error-lookup";
import {
  isCanonicalConcept,
  type OntologyChangeset,
  type KnowledgeGraphEdge,
  type KnowledgeGraphNode,
} from "@/entities/knowledge-graph";
import { buildConceptEgo, matchNodeId } from "../model/build-concept-ego";
import { useFollowVaultChanges } from "../model/use-follow-vault-changes";
import { useGitInit } from "../model/use-git-init";
import { useGitProbe } from "../model/use-git-probe";
import { useGitRemote } from "../model/use-git-remote";
import { useGitRestore } from "../model/use-git-restore";
import { useGitSnapshot } from "../model/use-git-snapshot";
import { useGitWorkspace } from "../model/use-git-workspace";
import { useWorkbenchSelection } from "../model/use-workbench-selection";
import type { ChangedDocument } from "./PendingDocumentPane";
import { DesktopBody, type GitStage } from "./DesktopBody";
import { NoVaultSetup } from "./setup-panels";
import { cn } from "@/shared/lib/cn";
import { PageHeaderBar, WaitStage } from "@/shared/ui";
import { PAGE_HEADER_FRAMES } from "@/shared/ui/layout/page-header-bar";
import { PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from "@/shared/ui/tokens/page-frame";

/**
 * Git's body is a work area, so it wears the title bar's own gutter: the track, the columns and the
 * bar's folder name share one left x and one right x, and a wider window adds equal margins. A
 * gutter rather than a centred column, so the body still scrolls at the window's edge.
 */
const GIT_BODY_GUTTER_X = PAGE_HEADER_FRAMES.page;

/**
 * Atlas Git, the body of the history destination: setup mode until the screen can record,
 * then one workbench of step list, commit dock and the selection's detail. Trust charter:
 * mount-time queries are read-only, and writes run only from their own button's click.
 */

export interface AtlasGitPanelProps {
  /** Absolute path of the open folder; null or undefined shows the no-folder stage. */
  vaultPath?: string | null;
  sessionChangeset?: OntologyChangeset | null;
  /**
   * The vault graph, used to map a step's files onto concepts. Passed in rather than read through
   * `useOntologyInsight`, so tests of this widget need no provider.
   */
  graph?: { nodes: readonly KnowledgeGraphNode[]; edges: readonly KnowledgeGraphEdge[] } | null;
  /** Concepts whose code changed after their document, from the map's evidence walk. */
  staleIds?: ReadonlySet<string>;
  className?: string;
}

const NO_STALE: ReadonlySet<string> = new Set();

export function AtlasGitPanel({
  vaultPath = null,
  sessionChangeset = null,
  graph = null,
  staleIds = NO_STALE,
  className,
}: AtlasGitPanelProps) {
  const t = useTranslations("atlasGit");
  const nativeErrors = useNativeErrorLookup();
  const format = useFormatter();
  // Kind names come from the `kinds` namespace; a key minted here would drift from it.
  const tKinds = useTranslations("kinds");
  const kindLabel = useCallback(
    (kind: string) => {
      const known = ["project", "domain", "capability", "element", "document", "vault-readme"];
      return tKinds(known.includes(kind) ? kind : "unknown");
    },
    [tKinds],
  );

  // The exported HTML knows no folder yet; saying "no folder" there would flash before the app's own.
  const hydrated = useHydrated();

  const { gitInstalled, probeGit } = useGitProbe(vaultPath);
  const {
    status,
    remoteState,
    setOriginJustSaved,
    currentBranch,
    changes,
    diffText,
    diffTooLarge,
    history,
    historyHasMore,
    historyLimit,
    setHistoryLimit,
    historyNowMs,
    loadState,
    loadErrorText,
    refresh,
    loadMoreHistory,
    setJumpHash,
    historyShort,
  } = useGitWorkspace({ vaultPath, nativeErrors });
  // The bridge's `relativeTime` is git-formatted and may be in another language, so it is only
  // a fallback. One reference instant per read keeps wording stable across unrelated renders
  // and fresh after a refresh.
  const localizedHistory = useMemo(
    () =>
      history.map((commit) => {
        const instant = new Date(commit.isoTime);
        if (Number.isNaN(instant.getTime())) return commit;
        try {
          return {
            ...commit,
            relativeTime: format.relativeTime(instant, historyNowMs),
          };
        } catch {
          return commit;
        }
      }),
    [format, history, historyNowMs],
  );
  /*
   * The concepts each step changed, from the per-commit files' kind and slug matched to vault
   * nodes. Both the node and the file's own kind go through `isCanonicalConcept`, so the
   * vault README (`vault-readme`) is never counted as a concept.
   */
  const conceptsByHash = useMemo(() => {
    const nodes = (graph?.nodes ?? []).filter(isCanonicalConcept);
    const map = new Map<string, { id: string; label: string; kind: string }[]>();
    for (const commit of history) {
      const seen = new Set<string>();
      const list: { id: string; label: string; kind: string }[] = [];
      for (const file of commit.files ?? []) {
        if (file.kind && !isCanonicalConcept({ kind: file.kind })) continue;
        const id = matchNodeId(file, nodes);
        if (!id || seen.has(id)) continue;
        const node = nodes.find((n) => n.id === id);
        if (!node) continue;
        seen.add(id);
        list.push({ id, label: node.display || node.title, kind: node.kind });
      }
      map.set(commit.hash, list);
    }
    return map;
  }, [history, graph]);

  const egoFor = useCallback(
    (nodeId: string) =>
      graph ? buildConceptEgo(nodeId, graph.nodes, graph.edges) : null,
    [graph],
  );

  // Concepts are what the user judges; other files (`.gitignore`, `package.json`) are recorded
  // too but not for reading. The commit still covers everything.
  const { concepts, others } = useMemo(() => splitConceptChanges(changes), [changes]);
  /*
   * Each changed document with the concept it carries, named the way the map names it.
   * The pane reads documents, not kinds: the kind is the glyph on the chip, not a group
   * label over a single row.
   */
  const documents = useMemo<ChangedDocument[]>(() => {
    const nodes = graph?.nodes ?? [];
    return concepts.map((entry) => {
      const id = matchNodeId(entry, nodes);
      const node = id ? nodes.find((n) => n.id === id) : null;
      return {
        entry,
        label: node ? node.display || node.title : describeChangePath(entry.slug, { isConcept: true }).name,
        kind: entry.kind,
        id: node ? node.id : null,
      };
    });
  }, [concepts, graph]);
  const statusCounts = useMemo(() => countChangesByStatus(changes), [changes]);
  const predictedSubject = useMemo(() => formatSnapshotSummary(changes), [changes]);
  const hasChanges = changes.length > 0;

  // Per-file diffs with the git plumbing stripped, computed once: the default selection and
  // the per-row line counts both read it, and two computations could state two facts.
  const diffFiles = useMemo(() => parseUnifiedDiff(diffText), [diffText]);
  const {
    selection,
    selectStep,
    jumpToCommit,
    followed,
    setFollowed,
    setSelectionChoice,
    selectedPath,
    setSelectedPath,
    focusedConceptId,
    setFocusedConceptId,
  } = useWorkbenchSelection({
    history,
    historyHasMore,
    historyShort,
    historyLimit,
    setHistoryLimit,
    setJumpHash,
    hasChanges,
    hasRemoteOnly: remoteState === "tracking" && (status?.behind ?? 0) > 0,
  });

  // Before hydration (the server's HTML, the first client render) nothing is known yet, which is
  // the loading stage.
  const stage: GitStage = !hydrated
    ? "loading"
    : !vaultPath
      ? "no-vault"
      /*
       * Missing git is its own state, not an error: it shows the `gitInstallGuide()` guidance
       * under `surfaces.md`'s degradation-card contract.
       */
      : gitInstalled === false
        ? "not-installed"
      : loadState === "error"
        ? "error"
        : !status
          ? "loading"
          : status.initialized
            ? "workbench"
            : "not-initialized";

  const {
    confirming,
    setConfirming,
    pushOptIn,
    setPushOptIn,
    snapshotting,
    snapshotResult,
    snapshotError,
    snapshotPushFailure,
    snapshotMessage,
    setSnapshotMessage,
    confirmSnapshot,
  } = useGitSnapshot({
    vaultPath,
    remoteState,
    refresh,
    nativeErrors,
    setSelectionChoice,
    setSelectedPath,
    setFollowed,
  });
  const { initRunning, initError, initCopyState, copyInitCommand, startTracking } = useGitInit({
    vaultPath,
    refresh,
    nativeErrors,
  });
  const { restoreBusy, restoreNotice, restoreError, restoreDocument } = useGitRestore({
    vaultPath,
    t,
    refresh,
    nativeErrors,
    setSelectionChoice,
    setSelectedPath,
    setJumpHash,
    setFollowed,
  });
  const {
    remoteOpen,
    setRemoteOpen,
    remoteUrl,
    setRemoteUrl,
    remoteRunning,
    remoteError,
    remoteNotice,
    remoteBusy,
    remoteActionNotice,
    remoteActionError,
    checkedAtMs,
    runRemote,
    submitRemote,
  } = useGitRemote({
    vaultPath,
    t,
    refresh,
    nativeErrors,
    hasChanges,
    setConfirming,
    setPushOptIn,
    remoteState,
    currentBranch,
    headHash: status?.headHash ?? null,
    upstream: status?.upstream ?? null,
    setOriginJustSaved,
  });
  useFollowVaultChanges({
    vaultPath,
    refresh,
    followBusy: snapshotting || initRunning || remoteRunning || remoteBusy !== null || restoreBusy,
  });

  const checkedAgo = useMemo(() => {
    if (checkedAtMs === null) return null;
    try {
      return format.relativeTime(new Date(checkedAtMs), Math.max(historyNowMs, checkedAtMs));
    } catch {
      return null;
    }
  }, [checkedAtMs, format, historyNowMs]);
  const branchRef =
    stage === "workbench" && status?.branch ? (
      <span
        data-testid="atlas-git-location-ref"
        title={status.upstream ? `${status.branch} → ${status.upstream}` : status.branch}
        className="inline-flex min-w-0 items-center gap-1.5 font-mono text-label leading-label text-[color:var(--color-text-tertiary)]"
      >
        <span className="truncate">{remoteState === "detached" ? (status.headShortHash ?? status.branch) : status.branch}</span>
        {status.upstream ? (
          <span className="truncate text-[color:var(--color-text-quaternary)]">→ {status.upstream}</span>
        ) : null}
      </span>
    ) : null;

  return (
    <section
      aria-label={t("title")}
      data-testid="atlas-git-panel"
      data-stage={stage}
      // No border or background: GitPage owns the frame, so a card shell here would double it.
      className={cn("flex w-full min-h-0 flex-col", className)}
    >
      <PageHeaderBar
        frame="page"
        title={t("title")}
        titleAs={stage === "workbench" ? "h1" : "p"}
        meta={branchRef}
      />
      <div
        className={cn(
          "relative flex min-h-0 flex-1 flex-col overflow-y-auto",
          GIT_BODY_GUTTER_X,
          stage === "workbench"
            ? // Below `lg` the bottom tab bar overlays the page, so the last surface reserves
              // its height (design.md touch contract).
              "pt-7 max-lg:pb-[calc(var(--topology-mobile-bottom-tab-reserve)+12px)] lg:overflow-hidden"
            : PAGE_STAGE_FILL,
        )}
      >
        {stage === "loading" ? (
          <WaitStage
            mark="reading"
            title={t("loading")}
            detail={t("scopeNotice")}
            delayed
            data-testid="atlas-git-loading"
            className={PAGE_WAIT_LIFT}
          />
        ) : stage === "workbench" ||
          stage === "not-installed" ||
          stage === "not-initialized" ||
          stage === "error" ? (
          <DesktopBody
            snapshotMessage={snapshotMessage}
            setSnapshotMessage={setSnapshotMessage}
            hostPlatformHint={
              typeof navigator === "undefined"
                ? ""
                : navigator.platform || navigator.userAgent
            }
            onRecheckGit={() => {
              void probeGit();
              void refresh();
            }}
            key={stage}
            t={t}
            vaultPath={vaultPath ?? null}
            stage={stage}
            loadErrorText={loadErrorText}
            status={status}
            documents={documents}
            otherChanges={others}
            statusCounts={statusCounts}
            changeCount={changes.length}
            predictedSubject={predictedSubject}
            hasChanges={hasChanges}
            confirming={confirming}
            setConfirming={setConfirming}
            pushOptIn={pushOptIn}
            setPushOptIn={setPushOptIn}
            snapshotting={snapshotting}
            snapshotResult={snapshotResult}
            snapshotPushFailure={snapshotPushFailure}
            snapshotError={snapshotError}
            confirmSnapshot={confirmSnapshot}
            onRetry={refresh}
            selection={selection}
            setSelection={selectStep}
            diffFiles={diffFiles}
            diffTooLarge={diffTooLarge}
            history={localizedHistory}
            historyHasMore={historyHasMore}
            historyMoreBusy={historyShort}
            onMoreHistory={loadMoreHistory}
            onRestoreDocument={restoreDocument}
            onJumpToCommit={jumpToCommit}
            followed={followed}
            whenOf={(isoTime: string) => {
              const instant = new Date(isoTime);
              if (Number.isNaN(instant.getTime())) return isoTime;
              try {
                return format.relativeTime(instant, historyNowMs);
              } catch {
                return isoTime;
              }
            }}
            restoreBusy={restoreBusy}
            restoreNotice={restoreNotice}
            restoreError={restoreError}
            selectedPath={selectedPath}
            setSelectedPath={setSelectedPath}
            initRunning={initRunning}
            initError={initError}
            initCopyState={initCopyState}
            onInit={startTracking}
            onCopyInitCommand={copyInitCommand}
            remoteOpen={remoteOpen}
            setRemoteOpen={setRemoteOpen}
            remoteUrl={remoteUrl}
            setRemoteUrl={setRemoteUrl}
            remoteRunning={remoteRunning}
            remoteError={remoteError}
            remoteNotice={remoteNotice}
            onSetRemote={submitRemote}
            remoteState={remoteState}
            remoteBusy={remoteBusy}
            onRemoteAction={(kind) => void runRemote(kind)}
            remoteActionNotice={remoteActionNotice}
            remoteActionError={remoteActionError}
            checkedAgo={checkedAgo}
            historyNowMs={historyNowMs}
            staleIds={staleIds}
            sessionChangeset={sessionChangeset}
            concepts={conceptsByHash}
            egoFor={egoFor}
            kindLabel={kindLabel}
            focusedConceptId={focusedConceptId}
            setFocusedConceptId={setFocusedConceptId}
          />
        ) : (
          <NoVaultSetup key={stage} t={t} />
        )}
      </div>
    </section>
  );
}
