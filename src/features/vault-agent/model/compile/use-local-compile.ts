import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { isListedWikiPage, type LibrarySourceRow } from "@/entities/docs-vault";
import { useLocalVault, useVaultSessionIdentityScope, VaultConflictError } from "@/entities/vault-session";
import { holdPage } from "@/shared/lib/desktop-shell/closed-window";
import { codedFailure } from "@/shared/lib/failures/failure-code";
import type { NoticeCode, TurnErrorCode } from "@/shared/lib/llm-connection/agent-turn-protocol";

import { buildCompileConsentCard, type CompileConsentCard } from "./compile-consent-card";
import { COMPILE_SOURCES_PER_TURN, READABLE_SOURCE_FORMATS } from "./compile-turn-protocol";
import { runCompileTurn } from "./run-compile-turn";
import { applyProposal } from "../proposals/proposal-applier";
import type { ToolCallRecord } from "../turn-view";

/**
 * Compile run by the model on this computer, apart from `use-vault-agent.ts`'s ontology
 * conversation. The app runs the turn and proposes pages. Writes go only through `applyProposal` from `allow()`.
 */

type LocalCompileStatus = "idle" | "running" | "waiting" | "applying" | "written" | "failed";

/** Why a turn or its writing stopped. The card says it in the reader's words; nothing here is a sentence. */
export type LocalCompileFailure =
  /** `detail` is the runner's own answer, quoted apart from the card's sentence. */
  | { kind: "turn"; code: TurnErrorCode; detail: string | null }
  | { kind: "page-changed"; paths: readonly string[] }
  | { kind: "thrown"; during: "turn" | "write"; error: unknown };

export interface LocalCompileSession {
  status: LocalCompileStatus;
  /** Transient vault identity captured when this compile turn started, never the later current vault. */
  originVaultScope: string | null;
  turn: { id: string } | null;
  card: CompileConsentCard | null;
  /** Why the turn ended before the model said it was done. */
  endedBy: NoticeCode | null;
  failure: LocalCompileFailure | null;
  /** Set when the folder could not be read again after the writing stopped. */
  refreshFailure: { thrown: unknown } | null;
  writtenPaths: string[];
  targets: string[];
  /** A structured tool snapshot for the Library's bounded activity overlay. */
  toolActivity: {
    id: string;
    name: string;
    args: unknown;
    phase: "active" | "complete";
    outcome: ToolCallRecord["outcome"] | null;
  } | null;
  /** `targets`: the source paths the brief names; without them the runner's own `targets`. */
  run: (brief: string, targets?: readonly string[]) => Promise<void>;
  allow: () => Promise<void>;
  dismiss: () => void;
  stop: () => void;
}

export interface UseLocalCompileArgs {
  vaultRoot: string | null;
  endpoint: { baseUrl: string; model: string } | null;
  sources: readonly LibrarySourceRow[];
  labels: {
    createFile: (path: string) => string;
    modifyFile: (path: string) => string;
  };
}

let turnSeq = 0;

/** Waiting sources this route can open; a PDF is left out, and the shelf points it at a coding agent. */
export function opensLocally(row: LibrarySourceRow): boolean {
  return READABLE_SOURCE_FORMATS.includes(row.format.trim().toLowerCase().replace(/^\./, ""));
}

export function selectLocalCompileTargets(
  sources: readonly LibrarySourceRow[],
): LibrarySourceRow[] {
  // Part-read sources are work this route can do, not a format problem.
  return sources.filter((row) => row.needsCompile && opensLocally(row));
}

export function useLocalCompile({
  vaultRoot,
  endpoint,
  sources,
  labels,
}: UseLocalCompileArgs): LocalCompileSession {
  const vault = useLocalVault("fileHandles", "manifest");
  const vaultSessionScope = useVaultSessionIdentityScope();
  const [status, setStatus] = useState<LocalCompileStatus>("idle");
  const [originVaultScope, setOriginVaultScope] = useState<string | null>(null);
  const [turn, setTurn] = useState<LocalCompileSession["turn"]>(null);
  const [card, setCard] = useState<CompileConsentCard | null>(null);
  const [endedBy, setEndedBy] = useState<NoticeCode | null>(null);
  const [failure, setFailure] = useState<LocalCompileFailure | null>(null);
  const [refreshFailure, setRefreshFailure] = useState<LocalCompileSession["refreshFailure"]>(null);
  const [writtenPaths, setWrittenPaths] = useState<string[]>([]);
  const [toolActivity, setToolActivity] = useState<LocalCompileSession["toolActivity"]>(null);
  const abortRef = useRef<AbortController | null>(null);

  const targets = useMemo(
    () =>
      // Leave the existing three-page/ten-round budget for related reads and revisions.
      selectLocalCompileTargets(sources).map((row) => row.path).slice(0,
        vault.manifest?.docs.some(isListedWikiPage) ? 1 : COMPILE_SOURCES_PER_TURN),
    [sources, vault.manifest],
  );

  /** The page as it is when Allow is pressed, to compare with what the card showed. */
  const readExistingPage = useCallback(
    async (slug: string) => {
      const handle = vault.fileHandles.get(slug);
      if (!handle) return null;
      // Both text and timestamp must describe this snapshot, even when the folder's manifest has
      // not refreshed.
      const file = await handle.getFile();
      return { text: await file.text(), mtime: file.lastModified };
    },
    [vault.fileHandles],
  );

  const stop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStatus((current) => (current === "running" ? "idle" : current));
  }, []);

  useEffect(() => () => stop(), [stop, vaultRoot, vaultSessionScope]);

  const isUnderWay = status === "running" || status === "waiting" || status === "applying";
  useEffect(() => {
    holdPage("local-compile", isUnderWay);
    return () => holdPage("local-compile", false);
  }, [isUnderWay]);

  const run = useCallback(
    async (brief: string, named?: readonly string[]) => {
      if (!vaultRoot || !endpoint) return;
      // One list drives the brief, the system prompt and the review pages.
      const turnTargets = named ? [...named] : targets;
      // Async completion may outlive a provider switch. The result belongs to the vault that
      // started it, so consumers can refuse to replay it into the newly selected vault.
      setOriginVaultScope(vaultSessionScope);
      setStatus("running");
      setCard(null);
      setEndedBy(null);
      setFailure(null);
      setRefreshFailure(null);
      setWrittenPaths([]);
      setToolActivity(null);

      const controller = new AbortController();
      abortRef.current = controller;

      turnSeq += 1;
      setTurn({ id: `compile-${turnSeq}` });

      try {
        const end = await runCompileTurn({
          turn: {
            vaultPath: vaultRoot,
            baseUrl: endpoint.baseUrl,
            model: endpoint.model,
            brief,
            targets: turnTargets,
            reviewPages: [...new Set(sources.filter((row) => turnTargets.includes(row.path)).flatMap((row) => row.reviewPages ?? []))],
            sources: sources.map(({ path, format }) => ({ path, format })),
            pages: (vault.manifest?.docs ?? [])
              .filter(isListedWikiPage)
              .map(({ slug, title }) => ({ slug, title })),
          },
          signal: controller.signal,
          onEvent(event) {
            if (event.kind === "notice" && !controller.signal.aborted) setEndedBy(event.code);
            if (event.kind !== "toolCall" && event.kind !== "toolResult") return;
            setToolActivity({
              id: event.callId,
              name: event.name,
              args: event.args,
              phase: event.kind === "toolCall" ? "active" : "complete",
              outcome: event.kind === "toolCall" ? null : event.outcome,
            });
          },
        });

        if (controller.signal.aborted) return;
        if (!end) throw codedFailure("app-required");
        if (end.kind === "cancelled") {
          setStatus("idle");
          return;
        }
        if (end.kind === "failed") {
          setFailure({ kind: "turn", code: end.code, detail: end.detail });
          setStatus("failed");
          return;
        }
        const built = buildCompileConsentCard(end.proposals, {
          labels: { createFile: labels.createFile, modifyFile: labels.modifyFile },
        });
        setCard(built);
        /* A turn that proposed nothing still ends on a card with its own sentence and no Allow. */
        setStatus("waiting");
      } catch (error) {
        if (controller.signal.aborted) return;
        setFailure({ kind: "thrown", during: "turn", error });
        setStatus("failed");
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [endpoint, labels, sources, targets, vault.manifest, vaultRoot, vaultSessionScope],
  );

  const allow = useCallback(async () => {
    const proposal = card?.proposal;
    if (!proposal || status !== "waiting") return;
    // Lock before the await: without it a double press is two concurrent vault writes.
    setStatus("applying");
    const currentMtimes = new Map<string, number>();
    try {
      // Compare the exact before text as well as the time, which can miss an edit made while the
      // card is open; check every change before the sequential writes start.
      for (const change of proposal.changes) {
        for (const file of change.files) {
          if (file.kind !== "modify") continue;
          const slug = file.path.replace(/\.md$/, "");
          const current = await readExistingPage(slug);
          if (!current || current.text !== file.before || current.mtime !== change.expectedMtime) {
            setFailure({ kind: "page-changed", paths: [file.path] });
            setStatus("failed");
            return;
          }
          currentMtimes.set(slug, current.mtime);
        }
      }
    } catch (error) {
      setFailure({ kind: "thrown", during: "write", error });
      setStatus("failed");
      return;
    }
    const outcome = await applyProposal(
      proposal,
      {
        createDoc: (slug, content) => vault.createDoc(slug, content),
        saveDoc: (slug, content, seen) => vault.saveDoc(slug, content, seen),
        currentMtime: (slug) => currentMtimes.get(slug),
        refresh: () => vault.refresh(),
      },
    );
    if (outcome.status === "applied") {
      setWrittenPaths(outcome.writtenPaths);
      setStatus("written");
      return;
    }
    if (outcome.status === "failed") {
      setWrittenPaths(outcome.writtenPaths);
      setRefreshFailure("refreshError" in outcome ? { thrown: outcome.refreshError } : null);
    }
    const changed = outcome.status === "conflict"
      ? outcome.conflictedPaths
      : outcome.error instanceof VaultConflictError ? [`${outcome.error.slug}.md`] : null;
    setFailure(changed
      ? { kind: "page-changed", paths: changed }
      : { kind: "thrown", during: "write", error: outcome.status === "failed" ? outcome.error : null });
    setStatus("failed");
  }, [card, readExistingPage, status, vault]);

  const dismiss = useCallback(() => {
    setCard(null);
    setFailure(null);
    setRefreshFailure(null);
    setWrittenPaths([]);
    setStatus("idle");
  }, []);

  return { status, originVaultScope, turn, card, endedBy, failure, refreshFailure, writtenPaths, targets, toolActivity, run, allow, dismiss, stop };
}
