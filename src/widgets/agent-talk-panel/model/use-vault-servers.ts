import { useMemo } from "react";

import { connectorAcpServers, runtimeOwnsWriteGate, vaultMcpServers, vaultSelfReadSlot } from "@/features/acp-session";
import { useVaultConnectors } from "@/features/mcp-connectors";
import { useAgentServer, useLocalVaultState } from "@/entities/vault-session";
import { isOrganizationFolder } from "@/shared/lib/vault-folder/folder-contents";

/** The tool servers a conversation of `runtimeId` in this folder is given, and Atlas's own among them once it is known. */
export function useVaultServers(vaultRoot: string | null, runtimeId: string | null, options: { connectors?: boolean } = {}) {
  const localVault = useLocalVaultState("agentConfigStatus", "handle", "manifest");
  const agentServer = useAgentServer();
  const withConnectors = options.connectors !== false;
  const vaultConnectors = useVaultConnectors(withConnectors ? localVault.handle : null);
  // An organization folder's docks never get Atlas's concept tools (`vaultMcpServers`).
  // Read per render: a memo keyed on the manifest keeps a switched-away folder alive (`vault-switch-release`).
  const organizationFolder = isOrganizationFolder(localVault.manifest);
  const mcpServers = useMemo((): unknown[] => {
    const registration =
      vaultSelfReadSlot(runtimeId) === "codex-config"
        ? {
            command: localVault.agentConfigStatus?.codexRegisteredCommand ?? null,
            validForCurrentVault: localVault.agentConfigStatus?.codexConfigValid === true,
          }
        : null;
    return [
      ...vaultMcpServers(agentServer.launch, vaultRoot, registration, {
        ownsWriteGate: runtimeOwnsWriteGate(runtimeId),
        organizationFolder,
      }),
      ...(withConnectors
        ? connectorAcpServers(vaultConnectors.connectors, runtimeId, vaultConnectors.allowedHere)
        : []),
    ];
  }, [
    agentServer.launch,
    localVault.agentConfigStatus?.codexConfigValid,
    localVault.agentConfigStatus?.codexRegisteredCommand,
    organizationFolder,
    runtimeId,
    vaultConnectors.allowedHere,
    vaultConnectors.connectors,
    vaultRoot,
    withConnectors,
  ]);
  return { mcpServers, agentServer };
}
