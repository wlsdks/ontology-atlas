import { useEffect, useState } from 'react';

import type { AccountRow } from '@/shared/lib/agent-accounts/agent-accounts-link';
import { agentAccountsLink } from '@/shared/lib/agent-accounts/tauri-agent-accounts-link';
import { onAgentRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import { useVisibleClock } from '@/shared/lib/render-timing/use-visible-clock';

import { onAccountsChanged } from './accounts-changed';
import { usageOf, type ShownUsage } from './account-state';

/** A window starts anew at a minute. */
const READ_MS = 60_000;

/** One Claude account with what is known of its plan, or why nothing is. */
export interface AccountUse {
  id: string;
  /** Null for the terminal's own account until the person names it. */
  name: string | null;
  /** The one last accepted; null where none is known. */
  address: string | null;
  opensNewTasks: boolean;
  usage: ShownUsage | { is: 'signedOut' | 'shellDecides' | 'folderGone' };
}

export type PlanUsage = AccountUse & { usage: Extract<ShownUsage, { is: 'figures' }> };

/** What the person does to see a figure where no account has one. */
export type UsageNeeds = 'signIn' | 'work';

async function listedAccounts(): Promise<readonly AccountRow[]> {
  try {
    const list = await agentAccountsLink.list();
    return list.is === 'done' ? list.value.accounts : [];
  } catch {
    return [];
  }
}

/** Null where nothing the person does here would bring one: no list, or accounts the shell decides. */
function needsOf(rows: readonly AccountRow[]): UsageNeeds | null {
  const usable = rows.filter(({ shellDecides, folderIsThere }) => !shellDecides && folderIsThere);
  if (usable.length === 0) return null;
  return usable.every(({ isSignedOut }) => isSignedOut) ? 'signIn' : 'work';
}

/** The figures of an account that nobody is signed in to, or whose folder went, belong to nobody who is here. */
function shownOf({ usage, shellDecides, isSignedOut, folderIsThere }: AccountRow, nowMs: number): AccountUse['usage'] {
  if (!folderIsThere) return { is: 'folderGone' };
  if (shellDecides) return { is: 'shellDecides' };
  return isSignedOut ? { is: 'signedOut' } : usageOf(usage, nowMs);
}

const hasFigures = (account: AccountUse): account is PlanUsage => account.usage.is === 'figures';

/**
 * How much of each Claude account's plan is used, for a line that stands on every screen: from Atlas's own list
 * alone, so no tool is asked who is signed in. The account new tasks open with comes first. `accounts` leaves out
 * those without a figure that stand in `listed`, and `needs` says what is missing when none has one. `isLookedAt` reads it
 * anew as a person opens it.
 */
export function usePlanUsage(isLookedAt = false): { accounts: PlanUsage[]; listed: AccountUse[]; needs: UsageNeeds | null; nowMs: number } {
  const nowMs = useVisibleClock(READ_MS);
  const [rows, setRows] = useState<readonly AccountRow[]>([]);
  useEffect(() => {
    const read = () => void listedAccounts().then(setRows);
    read();
    const leave = [onAgentRuntimesChanged(read), onAccountsChanged(read)];
    return () => leave.forEach(stop => stop());
  }, [nowMs, isLookedAt]);
  const listed = rows
    .toSorted((a, b) => Number(b.opensNewTasks) - Number(a.opensNewTasks))
    .map((row): AccountUse => ({ id: row.id, name: row.name, address: row.address, opensNewTasks: row.opensNewTasks, usage: shownOf(row, nowMs) }));
  const accounts = listed.filter(hasFigures);
  return { accounts, listed, needs: accounts.length > 0 ? null : needsOf(rows), nowMs };
}
