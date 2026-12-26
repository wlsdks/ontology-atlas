import type { TalkRuntimes } from "@/widgets/acp-chat-panel";
import type { useTopologyAuthoring } from "../authoring/use-topology-authoring";
import type { useTopologyVaultReadModel } from "../use-topology-vault-read-model";

import type { AcpTurnActivity } from "@/features/acp-session";
import { connectorAcpServers, runtimeOwnsWriteGate, vaultMcpServers, vaultSelfReadSlot } from "@/features/acp-session";
import { type AgentLiveWorkInput } from "@/features/agent-activity";
import { folderMappingRun, isMappingActive, mappingAnalysisId, workRuns } from "@/features/work-run";
import { useVaultConnectors } from "@/features/mcp-connectors";
import { isOrganizationFolder } from "@/shared/lib/vault-folder/folder-contents";
import { createVaultAcpWorkReceiptStore, type AcpWorkReceipt, type AcpWorkReceiptStore } from "@/shared/lib/meaning-transition/acp-work-receipt";
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { useCallback, useMemo, useRef } from "react";
import type { QuestionBasis } from "../map-features/panel-questions";
import { useAgentWorkOnScreen } from "./agent-marks/use-agent-work";
import { acpHeartbeatAgentName, buildAcpTurnHeartbeat, createVaultAcpHeartbeatStore, type AcpHeartbeatStore } from "../../lib/agent/acp-agent-heartbeat";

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

  const acpHeartbeatStore = useMemo<AcpHeartbeatStore | null>(
    () =>
      vault.status === "loaded" && vault.handle
        ? createVaultAcpHeartbeatStore(vault.handle)
        : null,
    [vault.status, vault.handle],
  );
  const acpWorkReceiptStore = useMemo<AcpWorkReceiptStore | null>(
    () =>
      vault.status === "loaded" && vault.handle
        ? createVaultAcpWorkReceiptStore(vault.handle)
        : null,
    [vault.status, vault.handle],
  );
  const refreshVault = vault.refresh;
  const handleAcpWorkReceipt = useCallback((receipt: AcpWorkReceipt) => {
    if (!acpWorkReceiptStore) return;
    // Nothing waits on the receipt; a refused append reaches the app log rather than nowhere.
    void acpWorkReceiptStore.append(receipt).then(() => refreshVault());
  }, [acpWorkReceiptStore, refreshVault]);
  // A ref, since the frame changes per tool call and the close handler reads it without re-render.
  // Null between turns.
  const acpTurnStartedAtRef = useRef<number | null>(null);
  const holdsHeartbeatRef = useLatestRef(vault.agentActivityStatus.kind === "written");
  const acpLiveWork = useMemo<AgentLiveWorkInput | null>(() => {
    const frame = acpTurnActivityFrame;
    if (!frame) return null;
    return {
      rawAgentName: acpHeartbeatAgentName(acpRuntimeId),
      phase: frame.activity.state,
      summary: frame.activity.summary,
      targetSlug: frame.activity.ontologySlug,
      lastTool: frame.activity.toolName,
      updatedAt: frame.at,
      startedAt: frame.startedAt,
    };
  }, [acpRuntimeId, acpTurnActivityFrame]);
  /** The turns under way by the conversation that tells them: a fix's check runs beside another one. */
  const turnsRef = useRef(new Map<string, AcpTurnActivity>());
  const handleAcpTurnActivityChange = useCallback(
    (conversation: string, told: AcpTurnActivity | null) => {
      const turns = turnsRef.current;
      turns.delete(conversation);
      if (told) turns.set(conversation, told);
      const activity = [...turns.values()].at(-1) ?? null;
      const wasRunning = acpTurnStartedAtRef.current !== null || holdsHeartbeatRef.current;
      if (activity) acpTurnStartedAtRef.current ??= Date.now();
      else acpTurnStartedAtRef.current = null;
      // React state first; the sidecar follows for external consumers and restarts.
      setAcpTurnActivityFrame((previous) => activity ? { activity, at: Date.now(), startedAt: previous?.startedAt ?? Date.now() } : null);
      const store = acpHeartbeatStore;
      if (!store) return;
      const agent = acpHeartbeatAgentName(acpRuntimeId);
      if (!activity || !agent) {
        // What was read of it outlives the turn on screen until the folder is read again.
        void store.clear().then(() => (wasRunning ? refreshVault() : undefined));
        return;
      }
      // Read at the turn, not held in the server list: a list that changed when a press began
      // would restart the session under its first request.
      const run = gitVaultPath ? folderMappingRun(workRuns.read(), gitVaultPath) : null;
      const mapAnalysisId = run && isMappingActive(run) ? mappingAnalysisId(run) : null;
      // The heartbeat is for other readers of the folder; a refused write reaches the app log.
      void store.write(buildAcpTurnHeartbeat({ agent, at: new Date(), activity, mapAnalysisId }));
    },
    [acpHeartbeatStore, acpRuntimeId, gitVaultPath, holdsHeartbeatRef, refreshVault, setAcpTurnActivityFrame],
  );
  /** The conversation the status speaks of, by the name it tells its turn under; null between turns. */
  const workingConversation = useCallback(() => [...turnsRef.current.keys()].at(-1) ?? null, []);
  return { acpLiveWork, workingConversation, acpTurnStartedAtRef, acpMcpServers, handleAcpTurnActivityChange, handleAcpWorkReceipt };
}
