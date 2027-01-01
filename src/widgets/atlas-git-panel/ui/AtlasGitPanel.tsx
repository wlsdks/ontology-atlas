import { useCallback, useEffect, useEffectEvent, useMemo, useRef, type ReactNode } from "react";
import { useFormatter, useTranslations } from "use-intl";
import { describeChangePath, parseUnifiedDiff, splitConceptChanges } from "@/shared/lib/git/atlas-git-record";
import { useFailureLookup } from "@/shared/lib/failures/use-failure-sentence";
import {
  isCanonicalConcept,
  type KnowledgeGraphEdge,
  type KnowledgeGraphNode,
} from "@/entities/knowledge-graph";
import type { RemoteAction } from "../lib/remote-state";
import { buildConceptEgo, matchNodeId } from "../model/build-concept-ego";
import type { ConceptCodeState } from "../model/use-concept-code-states";
import { useFollowVaultChanges } from "../model/use-follow-vault-changes";
import { useGitRestore } from "../model/use-git-restore";
import { useGitWorkspace } from "../model/use-git-workspace";
import { useWorkbenchSelection } from "../model/use-workbench-selection";
import type { ChangedDocument } from "./PendingDocumentPane";
import { GitWorkbench } from "./GitWorkbench";
import { cn } from "@/shared/lib/cn";
import { WaitStage } from "@/shared/ui";
import { PAGE_HEADER_FRAMES } from "@/shared/ui/layout/page-header-bar";
import { PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from "@/shared/ui/tokens/page-frame";


/**
 * The documents of the open folder in Git: what is not committed, every commit, and the reader of the
 * one that is picked. Mount-time queries are read-only; Discard and Restore run only from their own
 * confirm.
 */
export interface AtlasGitPanelProps {
  /** Absolute path of the open folder, inside a repository. */
  vaultPath: string;
  /**
   * The vault graph, used to map a step's files onto concepts. Passed in rather than read through
   * `useOntologyInsight`, so tests of this widget need no provider.
   */
  graph?: { nodes: readonly KnowledgeGraphNode[]; edges: readonly KnowledgeGraphEdge[] } | null;
  /** Concepts not known to match their code, from the map's evidence walk. */
  codeStates?: ReadonlyMap<string, ConceptCodeState>;
  /** Fetch, Pull or Push while it runs from the page's bar: documents wait, one write at a time. */
  remoteBusy?: RemoteAction | null;
  /** When the followed branch was last fetched; `null` or absent when that is not known. */
  lastFetchMs?: number | null;
  /** Names where the branch stands; when it changes, the folder is read again. */
  standing?: string;
  /** A document was discarded or restored, so what the page reads of the repository is old. */
  onWritten?: () => void;
  /** What stands here when the folder's changes cannot be read. */
  unreadable: (reason: string | null, retry: () => void) => ReactNode;
  /** In the title bar: where the press that brings the timeline stands on a narrow page. */
  /** Over the list of steps. */
  head?: ReactNode;
  listSeat?: HTMLElement | null;
  className?: string;
}

const NO_STATES: ReadonlyMap<string, ConceptCodeState> = new Map();

export function AtlasGitPanel({
  vaultPath,
  graph = null,
  codeStates = NO_STATES,
  remoteBusy = null,
  lastFetchMs = null,
  standing = "",
  onWritten,
  unreadable,
  head = null,
  listSeat = null,
  className,
}: AtlasGitPanelProps) {
  const t = useTranslations("atlasGit");
  const failureLookup = useFailureLookup();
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

  const {
    status,
    remoteState,
    changes,
    statusCounts,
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
  } = useGitWorkspace({ vaultPath, failureLookup });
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
    vaultPath,
    history,
    historyHasMore,
    historyShort,
    historyLimit,
    setHistoryLimit,
    setJumpHash,
    hasChanges,
    hasRemoteOnly: remoteState === "tracking" && (status?.behind ?? 0) > 0,
  });

  const { moveOn, restoreBusy, restoreSaid, unheld, restoreDocument, putBackDocument } = useGitRestore({
    vaultPath,
    refresh: async () => {
      await refresh();
      onWritten?.();
    },
    setSelectionChoice,
    setSelectedPath,
    setJumpHash,
    setFollowed,
  });
  useFollowVaultChanges({ vaultPath, refresh, followBusy: remoteBusy !== null || restoreBusy });
  const stood = useRef(standing);
  const readAgain = useEffectEvent(() => void refresh());
  useEffect(() => {
    if (stood.current === standing) return;
    stood.current = standing;
    readAgain();
  }, [standing]);
  /* A Pull shows what it touches while it runs: the remote stretch's scope pane. */
  const showPull = useEffectEvent(() => selectStep({ kind: "remote" }));
  useEffect(() => {
    if (remoteBusy === "pull") showPull();
  }, [remoteBusy]);

  const stage = loadState === "error" ? "error" : status?.initialized ? "workbench" : "loading";

  return (
    <section
      aria-label={t("title")}
      data-testid="atlas-git-panel"
      data-stage={stage}
      className={cn(
        "relative flex w-full min-h-0 flex-col",
        stage === "workbench"
          ? "overflow-hidden"
          : cn("overflow-y-auto", PAGE_HEADER_FRAMES.panes, PAGE_STAGE_FILL),
        className,
      )}
    >
      {stage === "error" ? (
        unreadable(loadErrorText, () => void refresh())
      ) : stage === "loading" || !status ? (
        <WaitStage
          mark="reading"
          title={t("loading")}
          delayed
          data-testid="atlas-git-loading"
          className={PAGE_WAIT_LIFT}
        />
      ) : (
        <GitWorkbench
          t={t}
          vaultPath={vaultPath}
          status={status}
          documents={documents}
          otherChanges={others}
          statusCounts={statusCounts}
          changeCount={changes.length}
          selection={selection}
          setSelection={(next) => {
            moveOn();
            selectStep(next);
          }}
          diffFiles={diffFiles}
          diffTooLarge={diffTooLarge}
          history={localizedHistory}
          historyHasMore={historyHasMore}
          historyMoreBusy={historyShort}
          historyNowMs={historyNowMs}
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
          restoreSaid={restoreSaid}
          unheld={unheld}
          onPutBack={() => void putBackDocument()}
          selectedPath={selectedPath}
          setSelectedPath={(path) => {
            moveOn();
            setSelectedPath(path);
          }}
          remoteState={remoteState}
          remoteBusy={remoteBusy}
          lastFetchMs={lastFetchMs}
          concepts={conceptsByHash}
          codeStates={codeStates}
          egoFor={egoFor}
          kindLabel={kindLabel}
          focusedConceptId={focusedConceptId}
          setFocusedConceptId={setFocusedConceptId}
          head={head}
          listSeat={listSeat}
        />
      )}
    </section>
  );
}
