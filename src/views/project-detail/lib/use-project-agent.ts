import { useCallback, useState } from "react";

import { useVaultAgentRuntime, type VaultAgentRuntime } from "@/widgets/acp-chat-panel";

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
  const [openingRequest, setOpeningRequest] = useState<ProjectAgentOpeningRequest | null>(null);

  const start = useCallback((text: string, kind: ProjectAgentOpeningRequest["kind"] = "brief") => {
    setOpeningRequest((current) => ({ kind, text, nonce: (current?.nonce ?? 0) + 1 }));
    setOpen(true);
  }, []);

  return { route, runtime, runtimes, runtimeId, setRuntimeId, mcpServers, open, setOpen, openingRequest, start };
}
