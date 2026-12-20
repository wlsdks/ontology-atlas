import { useSyncExternalStore } from 'react';
import { definePreference } from '@/shared/lib/preferences/preference-storage/define-preference';
import {
  closeCleanup,
  planCleanup,
  putBackCleanup,
  runCleanup,
  type CleanupEvent,
  type CleanupItem,
  type CleanupKept,
  type CleanupKeptReason,
  type CleanupPlan,
} from '@/shared/lib/work-status/tauri-cleanup';

export type CleanupPhase = 'idle' | 'fetching' | 'confirm' | 'removing' | 'done' | 'nothing' | 'failed';
export type CleanupRowStatus = 'waiting' | 'removing' | 'removed' | 'gone' | 'kept' | 'puttingBack' | 'putBack' | 'notPutBack';

export interface CleanupRow {
  item: CleanupItem;
  status: CleanupRowStatus;
  /** Why a row Rust re-checked stayed: `changed` or `gitStopped`. */
  reason: CleanupKeptReason | null;
  /** The branch or folder name that is taken now, for a row not put back. */
  taken: string | null;
  startedAtMs: number | null;
  endedAtMs: number | null;
}

export interface CleanupState {
  phase: CleanupPhase;
  /** Shown in the centre; hidden while it runs, the header carries the count. */
  open: boolean;
  plan: CleanupPlan | null;
  rows: CleanupRow[];
  freed: number | null;
  putBack: 'none' | 'running' | 'done';
  putBackCount: number | null;
}

export const IDLE_CLEANUP: CleanupState = { phase: 'idle', open: false, plan: null, rows: [], freed: null, putBack: 'none', putBackCount: null };

/** Seen once the person pressed Remove on the plan: later presses remove at once. Never a name or path. */
export const cleanupPlanSeen = definePreference<'unseen' | 'seen'>({
  key: 'atlas.workStatus.cleanupPlanSeen',
  values: ['unseen', 'seen'],
  fallback: 'unseen',
});

export function rowsOf(plan: CleanupPlan): CleanupRow[] {
  return plan.remove.map(item => ({ item, status: 'waiting', reason: null, taken: null, startedAtMs: null, endedAtMs: null }));
}

function withRow(state: CleanupState, key: string, change: Partial<CleanupRow>): CleanupState {
  return { ...state, rows: state.rows.map(row => (row.item.key === key ? { ...row, ...change } : row)) };
}

/** One step Rust sent, applied to what the dialog shows. */
export function applyCleanupEvent(state: CleanupState, event: CleanupEvent, nowMs: number): CleanupState {
  switch (event.event) {
    case 'removing':
      return withRow(state, event.key, { status: 'removing', startedAtMs: nowMs });
    case 'removed':
      return withRow(state, event.key, { status: 'removed', endedAtMs: nowMs });
    case 'gone':
      return withRow(state, event.key, { status: 'gone', endedAtMs: nowMs });
    case 'kept':
      return withRow(state, event.key, { status: 'kept', reason: event.reason, endedAtMs: nowMs });
    case 'finished':
      return { ...state, phase: 'done', freed: event.freed };
    case 'puttingBack':
      return withRow(state, event.key, { status: 'puttingBack' });
    case 'putBack':
      return withRow(state, event.key, { status: 'putBack' });
    case 'notPutBack':
      return withRow(state, event.key, { status: 'notPutBack', taken: event.name });
    case 'putBackFinished':
      return { ...state, putBack: 'done', putBackCount: event.count };
  }
}

export function removedCount(state: CleanupState): number {
  return state.rows.filter(row => row.status === 'removed' || row.status === 'gone').length;
}

/** Minutes left from the rows that finished, once one has; `null` before that or when none waits. */
export function remainingMinutes(state: CleanupState): number | null {
  const ended = state.rows.filter(row => row.startedAtMs !== null && row.endedAtMs !== null);
  const left = state.rows.filter(row => row.status === 'waiting' || row.status === 'removing').length;
  if (ended.length === 0 || left === 0) return null;
  const average = ended.reduce((sum, row) => sum + (row.endedAtMs! - row.startedAtMs!), 0) / ended.length;
  return Math.max(1, Math.ceil((average * left) / 60_000));
}

export interface KeptGroup {
  /** The reason's kind, with the holding branch for `inOther`. */
  key: string;
  reason: CleanupKeptReason;
  items: CleanupKept[];
}

/** Kept items grouped by reason, in Rust's order; ignored and secret paths are pooled per group. */
export function keptGroups(kept: readonly CleanupKept[]): KeptGroup[] {
  const groups = new Map<string, KeptGroup>();
  for (const item of kept) {
    const reason = item.reason;
    const key = reason.kind === 'inOther' ? `inOther:${reason.branch}` : reason.kind;
    const group = groups.get(key);
    if (!group) {
      groups.set(key, { key, reason, items: [item] });
      continue;
    }
    group.items.push(item);
    if ((reason.kind === 'files' || reason.kind === 'secret') && group.reason.kind === reason.kind) {
      const paths = [...new Set([...group.reason.paths, ...reason.paths])];
      group.reason = { kind: reason.kind, paths: paths.slice(0, 3), more: group.reason.more + reason.more + Math.max(0, paths.length - 3) };
    }
  }
  return [...groups.values()];
}

let state: CleanupState = IDLE_CLEANUP;
const listeners = new Set<() => void>();

function set(next: CleanupState) {
  state = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** What the cleanup dialog shows. It lives beyond the page, so a run hidden or left keeps counting. */
export function useCleanup(): CleanupState {
  return useSyncExternalStore(subscribe, () => state, () => IDLE_CLEANUP);
}

const onEvent = (event: CleanupEvent) => set(applyCleanupEvent(state, event, Date.now()));

function startRun(plan: CleanupPlan) {
  cleanupPlanSeen.write('seen');
  set({ ...state, phase: 'removing', open: true, plan, rows: rowsOf(plan) });
  runCleanup(plan.planId, onEvent).catch(() => set({ ...state, phase: 'failed' }));
}

/**
 * The header's press. A run in progress reopens its dialog; otherwise Rust fetches and plans, and
 * the plan shows first only on this Mac's first press.
 */
export async function pressCleanup(repositoryPath: string): Promise<void> {
  if (state.phase === 'fetching' || state.phase === 'removing' || state.putBack === 'running') {
    set({ ...state, open: true });
    return;
  }
  set({ ...IDLE_CLEANUP, phase: 'fetching', open: true });
  let plan: CleanupPlan;
  try {
    plan = await planCleanup(repositoryPath);
  } catch {
    set({ ...state, phase: 'failed' });
    return;
  }
  if (plan.remove.length === 0) {
    set({ ...state, phase: 'nothing', plan, rows: [] });
  } else if (cleanupPlanSeen.read() === 'unseen') {
    set({ ...state, phase: 'confirm', plan, rows: rowsOf(plan) });
  } else {
    startRun(plan);
  }
}

export function confirmCleanup() {
  if (state.phase === 'confirm' && state.plan) startRun(state.plan);
}

export function hideCleanup() {
  set({ ...state, open: false });
}

export function showCleanup() {
  set({ ...state, open: true });
}

export function putBackRemoved() {
  if (state.phase !== 'done' || state.putBack !== 'none' || !state.plan) return;
  set({ ...state, putBack: 'running' });
  putBackCleanup(state.plan.planId, onEvent).catch(() => set({ ...state, putBack: 'done', putBackCount: 0 }));
}

/** Cancel or Close: Put back ends, and Rust drops what it held for the dialog. */
export function closeCleanupDialog() {
  if (state.plan) void closeCleanup(state.plan.planId).catch(() => undefined);
  set(IDLE_CLEANUP);
}

/** A run still working, for the header while the dialog is hidden. */
export function isCleanupBusy(current: CleanupState): boolean {
  return current.phase === 'fetching' || current.phase === 'removing' || current.putBack === 'running';
}
