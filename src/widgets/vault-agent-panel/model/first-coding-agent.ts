import { useEffect, useState } from 'react';

import { AGENT_CLIENTS } from '@/entities/vault-session';
import { detectAcpRuntimes, type AcpRuntimeStatus } from '@/shared/lib/agent-chat/tauri-acp';

/**
 * The coding agents the dock offers to connect instead of a key, in the order it prefers them, each
 * by its ACP adapter's registry id (the same pairing as `RUNTIME_OF_CLIENT` on the Agents page).
 */
const DOCK_AGENTS = [
  { runtimeId: 'claude-acp', clientId: 'claude-code' },
  { runtimeId: 'codex-acp', clientId: 'codex' },
] as const;

/** On this computer, though it may still need a sign-in or a runtime: the Agents page's "here" group. */
const ON_THIS_COMPUTER: ReadonlySet<AcpRuntimeStatus['state']> = new Set([
  'ready',
  'login-needed',
  'login-unknown',
  'node-missing',
  'uvx-missing',
]);

/**
 * The product name the dock's Connect names: the first of Claude Code and Codex detected on this
 * computer, else Claude Code, whose install the Agents page then offers. O(runtimes).
 */
export function firstCodingAgentOf(runtimes: readonly AcpRuntimeStatus[] | null): string {
  const present = new Set((runtimes ?? []).filter((runtime) => ON_THIS_COMPUTER.has(runtime.state)).map((runtime) => runtime.id));
  const chosen = DOCK_AGENTS.find((agent) => present.has(agent.runtimeId)) ?? DOCK_AGENTS[0];
  return AGENT_CLIENTS.find((client) => client.id === chosen.clientId)?.name ?? chosen.clientId;
}

/**
 * Asks detection once while the dock offers a Connect; the disk-only pass suffices, since a sign-in
 * still needed is the Agents page's next step, not a reason to name another agent.
 */
export function useFirstCodingAgent(asking: boolean): string {
  const [runtimes, setRuntimes] = useState<AcpRuntimeStatus[] | null>(null);
  useEffect(() => {
    if (!asking) return undefined;
    let cancelled = false;
    void detectAcpRuntimes().then((found) => {
      if (!cancelled) setRuntimes(found);
    });
    return () => {
      cancelled = true;
    };
  }, [asking]);
  return firstCodingAgentOf(runtimes);
}
