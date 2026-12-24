import { useMemo } from "react";

import type { AgentActivityStatus } from "@/entities/vault-session";

type AgentConnectState =
  | { kind: "connected" }
  | { kind: "stale" }
  | { kind: "none" };

export interface UseAgentConnectModelArgs {
  agentActivityStatus: AgentActivityStatus | null;
}

export interface AgentConnectModel {
  status: AgentConnectState;
}

export function useAgentConnectModel({
  agentActivityStatus,
}: UseAgentConnectModelArgs): AgentConnectModel {

  const status = useMemo<AgentConnectState>(() => {
    if (agentActivityStatus?.kind !== "written") return { kind: "none" };
    return { kind: agentActivityStatus.stale ? "stale" : "connected" };
  }, [agentActivityStatus]);

  return { status };
}
