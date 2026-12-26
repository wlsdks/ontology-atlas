import { useCallback, useMemo, useRef } from "react";

import type { useLocalVault } from "@/entities/vault-session";
import type { AcpTurnActivity } from "@/features/acp-session";
import type { AgentLiveWorkInput } from "@/features/agent-activity";
import { folderMappingRun, isMappingActive, mappingAnalysisId, workRuns } from "@/features/work-run";
import { createVaultAcpWorkReceiptStore, type AcpWorkReceipt, type AcpWorkReceiptStore } from "@/shared/lib/meaning-transition/acp-work-receipt";
import { useLatestRef } from "@/shared/lib/use-latest-ref";

import { acpHeartbeatAgentName, buildAcpTurnHeartbeat, createVaultAcpHeartbeatStore, type AcpHeartbeatStore } from "../../lib/agent/acp-agent-heartbeat";

/** The turn under way as its conversation last told it. */
export interface TurnFrame {
  activity: AcpTurnActivity;
  at: number;
  startedAt: number;
}

interface Options {
  folder: string | null;
  vault: Pick<ReturnType<typeof useLocalVault>, "status" | "handle" | "refresh" | "agentActivityStatus">;
  runtimeId: string | null;
  frame: TurnFrame | null;
  setFrame: (next: (previous: TurnFrame | null) => TurnFrame | null) => void;
}

/** What the talk's turns tell of themselves: to the screen, to the folder's other readers while they run, and to its record once they end. */
export function useToldTurns({ folder, vault, runtimeId, frame, setFrame }: Options) {
  const heartbeatStore = useMemo<AcpHeartbeatStore | null>(
    () =>
      vault.status === "loaded" && vault.handle
        ? createVaultAcpHeartbeatStore(vault.handle)
        : null,
    [vault.status, vault.handle],
  );
  const receiptStore = useMemo<AcpWorkReceiptStore | null>(
    () =>
      vault.status === "loaded" && vault.handle
        ? createVaultAcpWorkReceiptStore(vault.handle)
        : null,
    [vault.status, vault.handle],
  );
  const refreshVault = vault.refresh;
  const keepReceipt = useCallback((receipt: AcpWorkReceipt) => {
    if (!receiptStore) return;
    // Nothing waits on the receipt; a refused append reaches the app log rather than nowhere.
    void receiptStore.append(receipt).then(() => refreshVault());
  }, [receiptStore, refreshVault]);
  // A ref, since the frame changes per tool call and the close handler reads it without re-render.
  // Null between turns.
  const turnStartedAtRef = useRef<number | null>(null);
  const holdsHeartbeatRef = useLatestRef(vault.agentActivityStatus.kind === "written");
  const liveWork = useMemo<AgentLiveWorkInput | null>(() => {
    if (!frame) return null;
    return {
      rawAgentName: acpHeartbeatAgentName(runtimeId),
      phase: frame.activity.state,
      summary: frame.activity.summary,
      targetSlug: frame.activity.ontologySlug,
      lastTool: frame.activity.toolName,
      updatedAt: frame.at,
      startedAt: frame.startedAt,
    };
  }, [runtimeId, frame]);
  /** The turns under way by the conversation that tells them: a fix's check runs beside another one. */
  const turnsRef = useRef(new Map<string, AcpTurnActivity>());
  const tellTurn = useCallback(
    (conversation: string, told: AcpTurnActivity | null) => {
      const turns = turnsRef.current;
      turns.delete(conversation);
      if (told) turns.set(conversation, told);
      const activity = [...turns.values()].at(-1) ?? null;
      const wasRunning = turnStartedAtRef.current !== null || holdsHeartbeatRef.current;
      if (activity) turnStartedAtRef.current ??= Date.now();
      else turnStartedAtRef.current = null;
      // React state first; the sidecar follows for external consumers and restarts.
      setFrame((previous) => activity ? { activity, at: Date.now(), startedAt: previous?.startedAt ?? Date.now() } : null);
      const store = heartbeatStore;
      if (!store) return;
      const agent = acpHeartbeatAgentName(runtimeId);
      if (!activity || !agent) {
        // What was read of it outlives the turn on screen until the folder is read again.
        void store.clear().then(() => (wasRunning ? refreshVault() : undefined));
        return;
      }
      // Read at the turn, not held in the server list: a list that changed when a press began
      // would restart the session under its first request.
      const run = folder ? folderMappingRun(workRuns.read(), folder) : null;
      const mapAnalysisId = run && isMappingActive(run) ? mappingAnalysisId(run) : null;
      // The heartbeat is for other readers of the folder; a refused write reaches the app log.
      void store.write(buildAcpTurnHeartbeat({ agent, at: new Date(), activity, mapAnalysisId }));
    },
    [heartbeatStore, runtimeId, folder, holdsHeartbeatRef, refreshVault, setFrame],
  );
  /** The conversation the status speaks of, by the name it tells its turn under; null between turns. */
  const workingConversation = useCallback(() => [...turnsRef.current.keys()].at(-1) ?? null, []);
  return { liveWork, workingConversation, turnStartedAtRef, tellTurn, keepReceipt };
}
