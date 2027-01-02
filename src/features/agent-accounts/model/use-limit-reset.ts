import { useEffect, useState } from 'react';

import type { AccountRow } from '@/shared/lib/agent-accounts/agent-accounts-link';
import { agentAccountsLink } from '@/shared/lib/agent-accounts/tauri-agent-accounts-link';
import { useVisibleClock } from '@/shared/lib/render-timing/use-visible-clock';

import { onAccountsChanged } from './accounts-changed';
import { limitResetOf, type LimitReset } from './limit-reset';

const READ_MS = 60_000;

const toldOf = (rows: readonly AccountRow[], account: string | null) => {
  const row = rows.find(({ id, folder }) => (account === null ? folder === null : id === account));
  return row && !row.shellDecides && !row.isSignedOut ? row.lastTold : null;
};

/** When the limit that Claude Code met at `hitAtMs` resets, by Atlas's own list alone. `account`: null for the terminal's own. Reads nothing while no limit was met. */
export function useLimitReset(account: string | null, hitAtMs: number | null): { reset: LimitReset; nowMs: number } | null {
  const nowMs = useVisibleClock(READ_MS);
  const [rows, setRows] = useState<readonly AccountRow[] | null>(null);
  useEffect(() => {
    if (hitAtMs === null) return;
    const read = () => void agentAccountsLink.list().then((list) => setRows(list.is === 'done' ? list.value.accounts : []), () => setRows([]));
    read();
    return onAccountsChanged(read);
  }, [hitAtMs, nowMs]);
  return hitAtMs === null || rows === null ? null : { reset: limitResetOf(toldOf(rows, account), hitAtMs, nowMs), nowMs };
}
