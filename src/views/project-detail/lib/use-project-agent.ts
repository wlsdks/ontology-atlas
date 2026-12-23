import { useCallback, useState } from "react";
import { useTranslations } from "use-intl";

import { nextRequestNonce, useRequestGivenBack, useVaultAgentRuntime, type VaultAgentRuntime } from "@/widgets/acp-chat-panel";

export type ProjectAgentRuntime = VaultAgentRuntime;

export interface ProjectAgentOpeningRequest {
  /** `brief` lays out the overview; `build` makes the first map of a project with no domains. */
  kind: "brief" | "build";
  text: string;
  /** The press in its own words: what the conversation shows for `text`. */
  shown: string;
  nonce: number;
  followsTool: true;
}

export function useProjectAgent(vaultRoot: string | null) {
  const t = useTranslations("projectPages.detail");
  const { route, runtime, runtimes, runtimeId, setRuntimeId, mcpServers } = useVaultAgentRuntime(vaultRoot);
  const [open, setOpen] = useState(false);
  const [request, setRequest] = useState<(ProjectAgentOpeningRequest & { vaultRoot: string | null }) | null>(null);

  const start = useCallback((text: string, kind: ProjectAgentOpeningRequest["kind"] = "brief") => {
    setRequest({ kind, text, shown: t(kind === "build" ? "emptyAskAgent" : "briefAskOpen"), nonce: nextRequestNonce(), followsTool: true, vaultRoot });
    setOpen(true);
  }, [t, vaultRoot]);
  // Another folder never sends a request pressed in this one.
  const openingRequest: ProjectAgentOpeningRequest | null = request?.vaultRoot === vaultRoot ? request : null;
  useRequestGivenBack({
    vaultRoot,
    keepKey: runtime && vaultRoot ? `project:${vaultRoot}:${runtime.id}` : null,
    request: openingRequest,
    nameOf: ({ shown }) => shown,
  });

  return { route, runtime, runtimes, runtimeId, setRuntimeId, mcpServers, open, setOpen, openingRequest, start };
}
