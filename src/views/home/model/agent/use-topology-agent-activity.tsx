import type { TalkRuntimes } from "@/widgets/agent-talk-panel";
import type { useTopologyAuthoring } from "../authoring/use-topology-authoring";
import type { useTopologyVaultReadModel } from "../use-topology-vault-read-model";

import { connectorServers, runtimeOwnsWriteGate, vaultMcpServers, vaultSelfReadSlot } from "@/features/agent-talk";
import { useVaultConnectors } from "@/features/mcp-connectors";
import { isOrganizationFolder } from "@/shared/lib/vault-folder/folder-contents";
import { useMemo } from "react";
import type { QuestionBasis } from "../map-features/panel-questions";
import { useAgentWorkOnScreen } from "./agent-marks/use-agent-work";
import { useToldTurns } from "./use-told-turns";

interface Options {
  topologyAuthoring: Pick<ReturnType<typeof useTopologyAuthoring>, "agentServer" | "talkTurnActivityFrame" | "setTalkTurnActivityFrame">;
  agentRuntimeController: Pick<TalkRuntimes, "agentRuntimeId">;
  questionBasis: QuestionBasis | null;
  topologyVaultReadModel: Pick<ReturnType<typeof useTopologyVaultReadModel>, "vault" | "gitVaultPath" | "ontologyInsight" | "heldGraph" | "selectedOntologyNode">;
}
export function useTopologyAgentActivity({ topologyVaultReadModel, agentRuntimeController, questionBasis, topologyAuthoring }: Options) {
  const { vault, gitVaultPath, ontologyInsight, heldGraph, selectedOntologyNode } = topologyVaultReadModel;
  useAgentWorkOnScreen({
    folder: gitVaultPath, nodes: ontologyInsight?.nodes, at: heldGraph,
    heartbeat: vault.agentActivityStatus, openConcept: selectedOntologyNode?.id ?? null,
  });
  const { agentRuntimeId } = agentRuntimeController;
  const sourceRoot=questionBasis?.vaultPath===gitVaultPath?questionBasis.sourceRoot:undefined;
  const { agentServer, talkTurnActivityFrame, setTalkTurnActivityFrame } = topologyAuthoring;

  // Read from the vault folder (`.ontology-atlas/connectors.json`) so both surfaces see the same
  // list.
  // Memoised below, or the consuming hook's `start` changes identity and its effect re-runs
  // forever.
  // A server the runtime already reads from the vault is not injected again
  // (`vault-mcp-server.ts`).
  const vaultConnectors = useVaultConnectors(vault.handle);
  // Read per render: a memo keyed on the manifest keeps a switched-away folder alive (`vault-switch-release`).
  const organizationFolder = isOrganizationFolder(vault.manifest);
  const sessionMcpServers = useMemo(() => {
    const registration =
      vaultSelfReadSlot(agentRuntimeId) === 'codex-config'
        ? {
          command: vault.agentConfigStatus?.codexRegisteredCommand ?? null,
          validForCurrentVault: vault.agentConfigStatus?.codexConfigValid === true,
        }
        : null;
    // Claude's isolated config already asks before every tool call, so a server gate would
    // double-prompt.
    return [
      ...vaultMcpServers(agentServer.launch, gitVaultPath, registration, {
        ownsWriteGate: runtimeOwnsWriteGate(agentRuntimeId),
        sourceRoot,
        organizationFolder,
      }),
      // The vault first: claude-agent-acp lets a later same-named entry win, and the instructions
      // name the vault server.
      // Atlas runs none of these; the agent spawns them (`connector-servers.ts`).
      ...connectorServers(vaultConnectors.connectors, agentRuntimeId, vaultConnectors.allowedHere),
    ];
  }, [
    agentServer.launch,
    gitVaultPath,
    agentRuntimeId,
    organizationFolder,
    sourceRoot,
    vault.agentConfigStatus?.codexConfigValid,
    vault.agentConfigStatus?.codexRegisteredCommand,
    vaultConnectors.allowedHere,
    vaultConnectors.connectors,
  ]);

  const { liveWork: agentLiveWork, workingConversation, turnStartedAtRef: talkTurnStartedAtRef, tellTurn: handleTalkTurnActivityChange, keepReceipt: handleAgentWorkReceipt } = useToldTurns({
    folder: gitVaultPath, vault, runtimeId: agentRuntimeId, frame: talkTurnActivityFrame, setFrame: setTalkTurnActivityFrame,
  });
  return { agentLiveWork, workingConversation, talkTurnStartedAtRef, sessionMcpServers, handleTalkTurnActivityChange, handleAgentWorkReceipt };
}
