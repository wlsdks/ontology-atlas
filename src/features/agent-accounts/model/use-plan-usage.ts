import { useEffect, useState } from 'react';

import type { AccountRow } from '@/shared/lib/agent-accounts/agent-accounts-link';
import { agentAccountsLink } from '@/shared/lib/agent-accounts/tauri-agent-accounts-link';
import { onAgentRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import { useVisibleClock } from '@/shared/lib/render-timing/use-visible-clock';

import { onAccountsChanged } from './accounts-changed';
import { usageOf, type ShownUsage } from './account-state';

/** A window starts anew at a minute. */
const READ_MS = 60_000;

export interface PlanUsage {
  id: string;
  /** Null for the terminal's own account until the person names it. */
  name: string | null;
  usage: Extract<ShownUsage, { is: 'figures' }>;
}

async function listedAccounts(): Promise<readonly AccountRow[]> {
  try {
    const list = await agentAccountsLink.list();
    return list.is === 'done' ? list.value.accounts : [];
  } catch {
    return [];
  }
}

/**
 * How much of each Claude account's plan is used, for a line that stands on every screen: from Atlas's own list
 * alone, so no tool is asked who is signed in. The account new tasks open with comes first. Those without a figure are left out.
 */
export function usePlanUsage(): { accounts: PlanUsage[]; nowMs: number } {
  const nowMs = useVisibleClock(READ_MS);
  const [rows, setRows] = useState<readonly AccountRow[]>([]);
  useEffect(() => {
    const read = () => void listedAccounts().then(setRows);
    read();
    const leave = [onAgentRuntimesChanged(read), onAccountsChanged(read)];
    return () => leave.forEach(stop => stop());
  }, [nowMs]);
  const accounts = rows
    .toSorted((a, b) => Number(b.opensNewTasks) - Number(a.opensNewTasks))
    .flatMap(({ id, name, usage, shellDecides, isSignedOut, folderIsThere }): PlanUsage[] => {
      const shown = shellDecides || isSignedOut || !folderIsThere ? null : usageOf(usage, nowMs);
      return shown?.is === 'figures' ? [{ id, name, usage: shown }] : [];
    });
  return { accounts, nowMs };
}
