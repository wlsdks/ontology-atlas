import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { isWikiPage, sourceNeedsCompile, type LibrarySourceRow } from "@/entities/docs-vault";
import { isWikiFurnitureSlug } from "@/shared/lib/library/wiki-page-schema";
import { useLocalVault, useVaultSessionIdentityScope } from "@/entities/vault-session";
import type { TurnErrorCode } from "@/shared/lib/llm-connection/agent-turn-protocol";
import { llmChatErrorMessage } from "@/shared/lib/llm-connection/tauri-llm";

import { buildCompileConsentCard, type CompileConsentCard } from "./compile-consent-card";
import { COMPILE_SOURCES_PER_TURN, READABLE_SOURCE_FORMATS, type CompileTurnEnd } from "./compile-turn-protocol";
import { runCompileTurn } from "./run-compile-turn";
import { applyProposal } from "../proposals/proposal-applier";
import type { ToolCallRecord } from "../turn-view";

/**
 * Compile run by the model on this computer, apart from `use-vault-agent.ts`'s ontology
 * conversation. The app runs the turn and proposes pages. Writes go only through `applyProposal` from `allow()`.
 */

type LocalCompileStatus = "idle" | "running" | "waiting" | "applying" | "written" | "failed";

export interface LocalCompileSession {
  status: LocalCompileStatus;
  /** Transient vault identity captured when this compile turn started, never the later current vault. */
  originVaultScope: string | null;
  turn: { id: string } | null;
  card: CompileConsentCard | null;
  errorMessage: string | null;
  refreshErrorMessage: string | null;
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
  return sources.filter((row) => sourceNeedsCompile(row) && opensLocally(row));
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
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [refreshErrorMessage, setRefreshErrorMessage] = useState<string | null>(null);
  const [writtenPaths, setWrittenPaths] = useState<string[]>([]);
  const [toolActivity, setToolActivity] = useState<LocalCompileSession["toolActivity"]>(null);
  const abortRef = useRef<AbortController | null>(null);

  const targets = useMemo(
    () =>
      // Leave the existing three-page/ten-round budget for related reads and revisions.
      selectLocalCompileTargets(sources).map((row) => row.path).slice(0,
        vault.manifest?.docs.some((doc) => isWikiPage(doc) && !isWikiFurnitureSlug(doc.slug)) ? 1 : COMPILE_SOURCES_PER_TURN),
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
      setErrorMessage(null);
      setRefreshErrorMessage(null);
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
              .filter((doc) => isWikiPage(doc) && !isWikiFurnitureSlug(doc.slug))
              .map(({ slug, title }) => ({ slug, title })),
          },
          signal: controller.signal,
          onEvent(event) {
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
        if (!end) throw new Error("desktop_bridge_unavailable");
        if (end.kind === "cancelled") {
          setStatus("idle");
          return;
        }
        if (end.kind === "failed") {
          setErrorMessage(failureMessage(end));
          setStatus("failed");
          return;
        }
        const built = buildCompileConsentCard(end.proposals, {
          // A save point belongs to the surfaces that own Git, as in `use-vault-agent.ts`; the card
          // says none was taken.
          vaultIsGit: false,
          labels: { createFile: labels.createFile, modifyFile: labels.modifyFile },
        });
        setCard(built);
        /* A turn that proposed nothing still ends on a card with its own sentence and no Allow. */
        setStatus("waiting");
      } catch (error) {
        if (controller.signal.aborted) return;
        setErrorMessage(llmChatErrorMessage(error));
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
      // card is open; check every selected change before the sequential writes start.
      for (const change of proposal.changes.filter((candidate) => candidate.selected)) {
        for (const file of change.files) {
          if (file.kind !== "modify") continue;
          const slug = file.path.replace(/\.md$/, "");
          const current = await readExistingPage(slug);
          if (!current || current.text !== file.before || current.mtime !== change.expectedMtime) {
            setErrorMessage(file.path);
            setStatus("failed");
            return;
          }
          currentMtimes.set(slug, current.mtime);
        }
      }
    } catch (error) {
      setErrorMessage(llmChatErrorMessage(error));
      setStatus("failed");
      return;
    }
    const outcome = await applyProposal(
      proposal,
      {
        createDoc: (slug, content) => vault.createDoc(slug, content),
        saveDoc: (slug, content, options) => vault.saveDoc(slug, content, options ?? {}),
        currentMtime: (slug) => currentMtimes.get(slug),
        refresh: () => vault.refresh(),
        snapshot: async () => null,
      },
      { snapshotLabel: "compile" },
    );
    if (outcome.status === "applied") {
      setWrittenPaths(outcome.writtenPaths);
      setStatus("written");
      return;
    }
    if (outcome.status === "failed") {
      setWrittenPaths(outcome.writtenPaths);
      setRefreshErrorMessage(outcome.refreshError ?? null);
    }
    setErrorMessage(
      outcome.status === "conflict"
        ? `${outcome.conflictedPaths.join(", ")}`
        : outcome.message,
    );
    setStatus("failed");
  }, [card, readExistingPage, status, vault]);

  const dismiss = useCallback(() => {
    setCard(null);
    setErrorMessage(null);
    setRefreshErrorMessage(null);
    setWrittenPaths([]);
    setStatus("idle");
  }, []);

  return { status, originVaultScope, turn, card, errorMessage, refreshErrorMessage, writtenPaths, targets, toolActivity, run, allow, dismiss, stop };
}

const COMPILE_FAILURES: Record<TurnErrorCode, string> = {
  "network-failed": "The runner could not be reached.",
  "timed-out": "The runner took too long to answer.",
  "rate-limited": "The runner refused another request just now.",
  rejected: "The runner rejected the request.",
  "audit-blocked": "The audit log could not be written, so nothing was sent.",
  "cloud-model": "This model runs on Ollama's servers, so nothing was sent.",
  "cloud-model-unconfirmed": "The runner did not confirm the model runs on this computer, so nothing was sent.",
  "provider-refused": "The runner refused to answer.",
  failed: "The turn failed.",
};

function failureMessage({ code, detail }: Extract<CompileTurnEnd, { kind: "failed" }>): string {
  return detail === null ? COMPILE_FAILURES[code] : `${COMPILE_FAILURES[code]} (${detail})`;
}
