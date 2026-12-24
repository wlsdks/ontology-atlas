import { invoke } from '@tauri-apps/api/core';

import type { CutOffAct } from '@/shared/contract/cut-off-acts';
import { call } from '@/shared/lib/atlas-client/call';
import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

export type { CutOffAct };

export type CutOffActs = { status: 'pending' } | { status: 'failed' } | { status: 'ready'; rows: readonly CutOffAct[] };

const PENDING: CutOffActs = { status: 'pending' };
const NONE: CutOffActs = { status: 'ready', rows: [] };

/**
 * The changes Atlas has no ending for, as its log stood at this start. No later moment adds one, so
 * the log is read once, by whoever looks first; a read that failed is made again by the next.
 */
export function createCutOffActs() {
  let shown = PENDING;
  let isRead = false;
  const listeners = new Set<() => void>();
  const say = (next: CutOffActs) => {
    shown = next;
    listeners.forEach((listener) => listener());
  };
  const read = async () => {
    if (!nativeInvoke()) return say(NONE);
    const reply = await call('acts_cut_off', {});
    isRead = reply.kind === 'ok';
    say(reply.kind === 'ok' ? { status: 'ready', rows: reply.value } : { status: 'failed' });
  };
  return {
    read: () => shown,
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (!isRead) {
        isRead = true;
        void read();
      }
      return () => listeners.delete(listener);
    },
    /** Rejects while the log could not take it: the row is then told again at the next start. */
    async dismiss({ id, n }: CutOffAct): Promise<void> {
      await invoke('acts_cut_off_dismiss', { id, n });
      if (shown.status === 'ready') say({ status: 'ready', rows: shown.rows.filter((row) => row.id !== id || row.n !== n) });
    },
  };
}

/** The one of this page. */
export const cutOffActs = createCutOffActs();
