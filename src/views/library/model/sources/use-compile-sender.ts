import { useCallback } from "react";
import type { useTranslations } from "use-intl";

import type { LibrarySourceRow } from "@/entities/docs-vault";
import { buildCompileBrief, type LibraryUiModel } from "@/features/library";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import type { useToast } from "@/shared/ui";

import { isDockColumn } from "../../lib/agent/dock-column";
import { compileLine } from "../../lib/agent/request-lines";
import type { useLibraryAgent } from "../../lib/agent/use-library-agent";
import { compileWriterId } from "../turns/writer-id";

/**
 * Builds the compile brief for a batch and starts it. Returns the number of the agent's request, or null
 * for a local turn; false after saying why, when the brief could not be built or started, so the batch
 * is not left marked as running. `onHome` says the Sources home follows it: where the conversation would
 * cover that list, it stays shut.
 */
export function useCompileSender({ agent, model, locale, nativeVaultRootPath, t, toast }: {
  agent: ReturnType<typeof useLibraryAgent>;
  model: LibraryUiModel;
  locale: string;
  nativeVaultRootPath: string | null;
  t: ReturnType<typeof useTranslations<"library">>;
  toast: ReturnType<typeof useToast>;
}) {
  return useCallback((batch: readonly LibrarySourceRow[], onHome: boolean): number | null | false => {
    try {
      return (onHome && !isDockColumn() ? agent.startAside : agent.start)({
        kind: 'compile',
        shown: compileLine(batch, t),
        sources: batch.map((row) => row.path),
        text: buildCompileBrief({
          sources: batch,
          existingPages: model.wikiPages,
          hashes: model.hashes,
          locale,
          execution: agent.route === 'local' ? 'local' : 'acp',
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
  }, [agent, locale, model.hashes, model.wikiPages, nativeVaultRootPath, t, toast]);
}
