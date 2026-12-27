import { useCallback, useEffect, useRef } from "react";
import type { useTranslations } from "use-intl";

import type { LibrarySourceRow } from "@/entities/docs-vault";
import { buildCompileBrief, type LibraryUiModel } from "@/features/library";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { nativeVaultFileHashes } from "@/shared/lib/vault-folder/native-vault/tauri-vault-fingerprint";
import type { useToast } from "@/shared/ui";

import { isDockColumn } from "../../lib/agent/dock-column";
import { compileLine } from "../../lib/agent/request-lines";
import type { useLibraryAgent } from "../../lib/agent/use-library-agent";
import { compileWriterId } from "../turns/writer-id";
import type { Digests } from "./use-continue-press";

/**
 * Builds the compile brief for a batch and starts it. Returns the number of the agent's request, or null
 * for a local turn; false after saying why, when the brief could not be built or started, so the batch
 * is not left marked as running. `onHome` says the Sources home follows it: where the conversation would
 * cover that list, it stays shut.
 *
 * The files are hashed at the press, so the agent has each digest it must write and runs no command for
 * it: a command asks the person, and the run stands still until they answer. A press whose folder was
 * left while they were read starts nothing.
 */
export function useCompileSender({ agent, model, locale, nativeVaultRootPath, isCurrent, t, toast }: {
  agent: ReturnType<typeof useLibraryAgent>;
  model: LibraryUiModel;
  locale: string;
  nativeVaultRootPath: string | null;
  /** The folder the press was made in is still the open one. */
  isCurrent: () => boolean;
  t: ReturnType<typeof useTranslations<"library">>;
  toast: ReturnType<typeof useToast>;
}) {
  const isMounted = useRef(false);
  useEffect(() => {
    isMounted.current = true;
    return () => { isMounted.current = false; };
  }, []);
  const { route } = agent;
  const prepare = useCallback(async (batch: readonly LibrarySourceRow[]): Promise<Digests | false> => {
    const digests = route === "local" ? null : await measured(nativeVaultRootPath, batch);
    return isMounted.current && isCurrent() ? digests : false;
  }, [isCurrent, nativeVaultRootPath, route]);
  const send = useCallback((batch: readonly LibrarySourceRow[], onHome: boolean, digests: Digests): number | null | false => {
    try {
      return (onHome && !isDockColumn() ? agent.startAside : agent.start)({
        kind: 'compile',
        shown: compileLine(batch, t),
        sources: batch.map((row) => row.path),
        text: buildCompileBrief({
          sources: batch,
          existingPages: model.wikiPages,
          hashes: digests ?? undefined,
          locale,
          execution: agent.route === 'local' ? 'local' : 'agent',
          writerId: compileWriterId(agent.route, agent.localModel, agent.runtime),
          vaultRoot: nativeVaultRootPath ?? "",
          now: new Date(),
        }),
      });
    } catch (error) {
      reportWebviewError("error", error);
      toast.show(t("wiki.compileFailed"), "error");
      return false;
    }
  }, [agent, locale, model.wikiPages, nativeVaultRootPath, t, toast]);
  return { prepare, send };
}

/** The digest of each file it could read; without one the agent is asked for it, so a failure stops nothing. */
async function measured(root: string | null, batch: readonly LibrarySourceRow[]): Promise<Digests> {
  try {
    return root === null ? null : await nativeVaultFileHashes(root, batch.map((row) => row.path));
  } catch (error) {
    reportWebviewError("error", error);
    return null;
  }
}
