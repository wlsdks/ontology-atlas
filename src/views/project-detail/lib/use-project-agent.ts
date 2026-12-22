import { useCallback, useState } from "react";

import { nextRequestNonce, useRequestGivenBack, useVaultAgentRuntime, type VaultAgentRuntime } from "@/widgets/acp-chat-panel";

export type ProjectAgentRuntime = VaultAgentRuntime;

export interface ProjectAgentOpeningRequest {
  /** `brief` lays out the overview; `build` makes the first map of a project with no domains. */
  kind: "brief" | "build";
  text: string;
  nonce: number;
}

export function useProjectAgent(vaultRoot: string | null) {
  const { route, runtime, runtimes, runtimeId, setRuntimeId, mcpServers } = useVaultAgentRuntime(vaultRoot);
  const [open, setOpen] = useState(false);
  const [request, setRequest] = useState<(ProjectAgentOpeningRequest & { vaultRoot: string | null }) | null>(null);

  const start = useCallback((text: string, kind: ProjectAgentOpeningRequest["kind"] = "brief") => {
    setRequest({ kind, text, nonce: nextRequestNonce(), vaultRoot });
    setOpen(true);
  }, [vaultRoot]);
  // Another folder never sends a request pressed in this one.
  const openingRequest: ProjectAgentOpeningRequest | null = request?.vaultRoot === vaultRoot ? request : null;
  useRequestGivenBack(vaultRoot, runtime && vaultRoot ? `project:${vaultRoot}:${runtime.id}` : null, openingRequest);

  return { route, runtime, runtimes, runtimeId, setRuntimeId, mcpServers, open, setOpen, openingRequest, start };
}
