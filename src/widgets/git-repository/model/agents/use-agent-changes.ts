import { useCallback, useEffect, useSyncExternalStore } from "react";

import type { AgentChangesOutput } from "@/shared/contract/agent-changes";
import { call } from "@/shared/lib/atlas-client/call";
import { nativeInvoke } from "@/shared/lib/desktop-shell/native-invoke";
import { useGitLook } from "@/shared/lib/open-vault/git-look";

export interface AgentChangesRead {
  /** `null` until there is an answer. */
  changes: AgentChangesOutput | null;
  /** The last read failed, so what is shown may be older. */
  hasFailed: boolean;
}

const NOTHING_READ: AgentChangesRead = { changes: null, hasFailed: false };
const reads = new Map<string, AgentChangesRead>();
const under = new Map<string, Promise<void>>();
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

async function readNow(vaultPath: string): Promise<void> {
  const reply = await call("agent_changes", { repositoryPath: vaultPath });
  const before = reads.get(vaultPath) ?? NOTHING_READ;
  // A folder that is in no repository, or not granted, has none.
  const changes = reply.kind === "ok" ? reply.value : before.changes;
  if (JSON.stringify(changes) === JSON.stringify(before.changes) && before.hasFailed === (reply.kind === "failed")) return;
  reads.set(vaultPath, { changes, hasFailed: reply.kind === "failed" });
  for (const listener of listeners) listener();
}

/** Reads what agents changed there, once more where a read is under way already. */
export async function readAgentChanges(vaultPath: string): Promise<void> {
  if (!nativeInvoke()) return;
  await under.get(vaultPath);
  const read = under.get(vaultPath) ?? readNow(vaultPath).finally(() => under.delete(vaultPath));
  under.set(vaultPath, read);
  await read;
}

/** Read as the screen opens and at each look at Git. */
export function useAgentChanges(vaultPath: string | null): AgentChangesRead {
  const look = useGitLook();
  useEffect(() => {
    if (vaultPath !== null) void readAgentChanges(vaultPath);
  }, [vaultPath, look]);
  const get = useCallback(() => (vaultPath === null ? NOTHING_READ : (reads.get(vaultPath) ?? NOTHING_READ)), [vaultPath]);
  return useSyncExternalStore(subscribe, get, () => NOTHING_READ);
}
