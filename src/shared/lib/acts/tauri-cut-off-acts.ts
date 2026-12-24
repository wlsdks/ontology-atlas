import { invoke } from '@tauri-apps/api/core';

import type { CutOffAct } from '@/shared/contract/cut-off-acts';
import { call } from '@/shared/lib/atlas-client/call';
import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

export type { CutOffAct };

/** The project a change is told against: whether it was made in the repository of either folder. */
export interface CutOffProject {
  openFolder: string | null;
  codeFolder: string | null;
}

export type CutOffActs = { status: 'pending' } | { status: 'failed' } | { status: 'ready'; rows: readonly CutOffAct[]; project: CutOffProject };

const PENDING: CutOffActs = { status: 'pending' };
const NOWHERE: CutOffProject = { openFolder: null, codeFolder: null };

/**
 * The changes Atlas has no ending for, as its log stood at this start. No later moment adds one, so
 * the log is read once for a project, by whoever looks first; a read that failed is made again by the
 * next. Rows stay as they were told until those of another project are read.
 */
export function createCutOffActs() {
  let shown = PENDING;
  let isRead = false;
  let project = NOWHERE;
  const listeners = new Set<() => void>();
  const say = (next: CutOffActs) => {
    shown = next;
    listeners.forEach((listener) => listener());
  };
  const read = async () => {
    isRead = true;
    const asked = project;
    if (!nativeInvoke()) return say({ status: 'ready', rows: [], project: asked });
    const reply = await call('acts_cut_off', { ...asked });
    if (asked !== project) return;
    isRead = reply.kind === 'ok';
    say(reply.kind === 'ok' ? { status: 'ready', rows: reply.value, project: asked } : { status: 'failed' });
  };
  return {
    read: () => shown,
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (!isRead) void read();
      return () => listeners.delete(listener);
    },
    /** Tells the rows against `next` from now on. */
    lookFrom(next: CutOffProject) {
      if (isSameProject(project, next)) return;
      project = next;
      void read();
    },
    /** Rejects while the log could not take it: the row is then told again at the next start. */
    async dismiss({ id, n }: CutOffAct): Promise<void> {
      await invoke('acts_cut_off_dismiss', { id, n });
      if (shown.status === 'ready') say({ ...shown, rows: shown.rows.filter((row) => row.id !== id || row.n !== n) });
    },
  };
}

export const isSameProject = (one: CutOffProject, other: CutOffProject) => one.openFolder === other.openFolder && one.codeFolder === other.codeFolder;

/** The one of this page. */
export const cutOffActs = createCutOffActs();
