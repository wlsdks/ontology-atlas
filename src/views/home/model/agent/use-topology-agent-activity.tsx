import type { TalkRuntimes } from "@/widgets/acp-chat-panel";
import type { useTopologyAuthoring } from "../authoring/use-topology-authoring";
import type { useTopologyVaultReadModel } from "../use-topology-vault-read-model";

import { connectorAcpServers, runtimeOwnsWriteGate, vaultMcpServers, vaultSelfReadSlot } from "@/features/acp-session";
import { useVaultConnectors } from "@/features/mcp-connectors";
import { isOrganizationFolder } from "@/shared/lib/vault-folder/folder-contents";
import { useMemo } from "react";
import type { QuestionBasis } from "../map-features/panel-questions";
import { useAgentWorkOnScreen } from "./agent-marks/use-agent-work";
import { useToldTurns } from "./use-told-turns";

interface Options {
  topologyAuthoring: Pick<ReturnType<typeof useTopologyAuthoring>, "agentServer" | "acpTurnActivityFrame" | "setAcpTurnActivityFrame">;
  acpRuntimeController: Pick<TalkRuntimes, "acpRuntimeId">;
  questionBasis: QuestionBasis | null;
  topologyVaultReadModel: Pick<ReturnType<typeof useTopologyVaultReadModel>, "vault" | "gitVaultPath" | "ontologyInsight" | "heldGraph" | "selectedOntologyNode">;
}
export function useTopologyAgentActivity({ topologyVaultReadModel, acpRuntimeController, questionBasis, topologyAuthoring }: Options) {
  const { vault, gitVaultPath, ontologyInsight, heldGraph, selectedOntologyNode } = topologyVaultReadModel;
  useAgentWorkOnScreen({
    folder: gitVaultPath, nodes: ontologyInsight?.nodes, at: heldGraph,
    heartbeat: vault.agentActivityStatus, openConcept: selectedOntologyNode?.id ?? null,
  });
  const { acpRuntimeId } = acpRuntimeController;
  const sourceRoot=questionBasis?.vaultPath===gitVaultPath?questionBasis.sourceRoot:undefined;
  const { agentServer, acpTurnActivityFrame, setAcpTurnActivityFrame } = topologyAuthoring;

  // Read from the vault folder (`.ontology-atlas/connectors.json`) so both surfaces see the same
  // list.
  // Memoised below, or the consuming hook's `start` changes identity and its effect re-runs
  // forever.
  // A server the runtime already reads from the vault is not injected again
  // (`vault-mcp-server.ts`).
  const vaultConnectors = useVaultConnectors(vault.handle);
  // Read per render: a memo keyed on the manifest keeps a switched-away folder alive (`vault-switch-release`).
  const organizationFolder = isOrganizationFolder(vault.manifest);
  const acpMcpServers = useMemo(() => {
    const registration =
      vaultSelfReadSlot(acpRuntimeId) === 'codex-config'
        ? {
          command: vault.agentConfigStatus?.codexRegisteredCommand ?? null,
          validForCurrentVault: vault.agentConfigStatus?.codexConfigValid === true,
        }
        : null;
    // Claude's isolated config already asks before every tool call, so a server gate would
    // double-prompt.
    return [
      ...vaultMcpServers(agentServer.launch, gitVaultPath, registration, {
        ownsWriteGate: runtimeOwnsWriteGate(acpRuntimeId),
        sourceRoot,
        organizationFolder,
      }),
      // The vault first: claude-agent-acp lets a later same-named entry win, and the instructions
      // name the vault server.
      // Atlas runs none of these; the agent spawns them (`connector-servers.ts`).
      ...connectorAcpServers(vaultConnectors.connectors, acpRuntimeId, vaultConnectors.allowedHere),
    ];
  }, [
    agentServer.launch,
    gitVaultPath,
    acpRuntimeId,
    organizationFolder,
    sourceRoot,
    vault.agentConfigStatus?.codexConfigValid,
    vault.agentConfigStatus?.codexRegisteredCommand,
    vaultConnectors.allowedHere,
    vaultConnectors.connectors,
  ]);

  const { liveWork: acpLiveWork, workingConversation, turnStartedAtRef: acpTurnStartedAtRef, tellTurn: handleAcpTurnActivityChange, keepReceipt: handleAcpWorkReceipt } = useToldTurns({
    folder: gitVaultPath, vault, runtimeId: acpRuntimeId, frame: acpTurnActivityFrame, setFrame: setAcpTurnActivityFrame,
  });
  return { acpLiveWork, workingConversation, acpTurnStartedAtRef, acpMcpServers, handleAcpTurnActivityChange, handleAcpWorkReceipt };
}
