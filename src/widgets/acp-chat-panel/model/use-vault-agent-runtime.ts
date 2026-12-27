import { useEffect, useState } from "react";

import { isGuardedRuntime } from "@/features/acp-session";
import { useRememberedTool } from "./use-remembered-tool";
import { useVaultServers } from "./use-vault-servers";
import { onAcpRuntimesChanged } from "@/shared/lib/agent-chat/runtimes-changed";
import { beforeAsked, detectAcpRuntimes, opensAsChat, signedInFirst, type AcpRuntimeStatus } from "@/shared/lib/agent-chat/tauri-acp";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { readAgentDefaults, usableDefault } from "@/shared/lib/preferences/agent-default-preferences";

export interface VaultAgentRuntime {
  id: string;
  label: string;
}

/**
 * What the ask can promise: `agent` may open a dock; `checking` is the moment before both the
 * runtime probe and the bundled-server read have answered; `unavailable` is an app without a
 * guarded runtime, a folder without a native path, or a server that cannot launch.
 */
export type VaultAgentRoute = "checking" | "agent" | "unavailable";

export function selectVaultAgentRuntimes(
  runtimes: readonly AcpRuntimeStatus[] | null | undefined,
): VaultAgentRuntime[] {
  return signedInFirst(runtimes ?? [])
    .filter(
      (runtime) =>
        opensAsChat(runtime) && runtime.verified && isGuardedRuntime(runtime.id, runtime.isolated),
    )
    .map(({ id, label }) => ({ id, label }));
}

/**
 * The tool a dock holds as each scan answers: the one it already holds, else the app's default tool,
 * else the first usable one. `useRememberedTool` then seats what the folder itself says, which outranks both.
 */
export function scannedRuntimeId(
  usable: ReadonlyArray<{ id: string }>,
  held: string | null,
  defaultRuntime: string,
): string | null {
  if (held && usable.some((runtime) => runtime.id === held)) return held;
  return usableDefault(defaultRuntime, usable) ?? usable[0]?.id ?? null;
}

export function resolveVaultAgentRoute({
  runtimeCheckComplete,
  serverCheckComplete,
  runtime,
  vaultRoot,
  serverReady,
}: {
  runtimeCheckComplete: boolean;
  serverCheckComplete: boolean;
  runtime: VaultAgentRuntime | null;
  vaultRoot: string | null;
  serverReady: boolean;
}): VaultAgentRoute {
  if (!runtimeCheckComplete || !serverCheckComplete) return "checking";
  if (runtime && vaultRoot && serverReady) return "agent";
  return "unavailable";
}

/**
 * The guarded ACP runtime a screen can dock a conversation to, read one way for every screen. It
 * lives in this widget because a feature-level hook would need a new edge in `same-layer-cross-import-ratchet`.
 */
export function useVaultAgentRuntime(
  vaultRoot: string | null,
  options: {
    /** Also hands the session the folder's registered connectors (`features/mcp-connectors`); Analysis does not. */
    connectors?: boolean;
  } = {},
): {
  runtimes: VaultAgentRuntime[];
  runtime: VaultAgentRuntime | null;
  runtimeId: string | null;
  setRuntimeId: (runtimeId: string) => void;
  runtimeCheckComplete: boolean;
  serverCheckComplete: boolean;
  serverReady: boolean;
  mcpServers: unknown[];
  route: VaultAgentRoute;
} {
  const [runtimes, setRuntimes] = useState<VaultAgentRuntime[]>([]);
  const [runtimeId, setRuntimeId] = useState<string | null>(null);
  const [runtimeCheckComplete, setRuntimeCheckComplete] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const apply = (list: Awaited<ReturnType<typeof detectAcpRuntimes>>) => {
      if (cancelled) return;
      const usable = selectVaultAgentRuntimes(list);
      setRuntimes(usable);
      setRuntimeId((current) =>
        scannedRuntimeId(usable, current, readAgentDefaults().conversation.runtime),
      );
    };
    void detectAcpRuntimes()
      .then((fast) => {
        apply(fast && beforeAsked(fast));
        return detectAcpRuntimes({ probeLogin: true });
      })
      .then(apply)
      .catch(() => apply(null))
      .finally(() => {
        if (!cancelled) setRuntimeCheckComplete(true);
      });
    const stopListening = onAcpRuntimesChanged(() => {
      void detectAcpRuntimes({ probeLogin: true, force: true }).then(apply, (error: unknown) => {
        // The agents already found stand.
        reportWebviewError("unhandledrejection", error);
      });
    });
    return () => {
      cancelled = true;
      stopListening();
    };
  }, []);

  const chooseRuntime = useRememberedTool({ vaultRoot, runtimes, runtimeId, setRuntimeId });
  const runtime = runtimes.find((candidate) => candidate.id === runtimeId) ?? null;
  const { mcpServers, agentServer } = useVaultServers(vaultRoot, runtimeId, options);

  const serverCheckComplete = agentServer.launch !== null || agentServer.reason !== null;
  const serverReady = agentServer.launch !== null;
  const route = resolveVaultAgentRoute({
    runtimeCheckComplete,
    serverCheckComplete,
    runtime,
    vaultRoot,
    serverReady,
  });

  return {
    runtimes,
    runtime,
    runtimeId,
    setRuntimeId: chooseRuntime,
    runtimeCheckComplete,
    serverCheckComplete,
    serverReady,
    mcpServers,
    route,
  };
}
