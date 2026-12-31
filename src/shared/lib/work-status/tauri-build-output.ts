import type { Amount, BuildOutputElsewhere, BuildOutputRead, BuildOutputStep } from '@/shared/contract/work-status';

import { offer, press, type Became, type Offer } from '../atlas-client/act';
import { call, type Reply } from '../atlas-client/call';
import { isWorkStatusAvailable, NO_APP } from './tauri-work-status';

/** `space`: how much is free alone. `output`: build output too. `worktrees`: with what each worktree holds, every file of it. */
export type DiskReads = 'space' | 'output' | 'worktrees';

/**
 * The disk and what could be cleared. More than `space` as the screen opens, then `space` alone: each second
 * while it is measuring or clearing, and more often while the worktrees are first counted. A figure nobody asks after for 15 seconds is given up.
 */
export function readBuildOutput(repositoryPath: string, reads: DiskReads): Promise<Reply<BuildOutputRead | null>> {
  if (!isWorkStatusAvailable()) return Promise.resolve(NO_APP);
  return call('build_output_read', { repositoryPath, readsFigure: reads !== 'space', readsWorktrees: reads === 'worktrees' });
}

/** The other repositories opened in Atlas, none measured. Hand a `path` back to `readBuildOutput` and `clearBuildOutput` on a press. */
export function listBuildOutputElsewhere(repositoryPath: string): Promise<Reply<BuildOutputElsewhere | null>> {
  if (!isWorkStatusAvailable()) return Promise.resolve(NO_APP);
  return call('build_output_elsewhere', { repositoryPath });
}

/** One press of a person. */
export interface BuildOutputPress {
  repositoryPath: string;
  step: BuildOutputStep;
  /** `readingId` of the figure whose amounts the person saw: nothing goes that it did not count. */
  readingId: string;
  /** The worktrees it may clear; absent or `null` for every one that was counted. */
  worktreeIds?: readonly string[] | null;
  /** Hears how each folder ended, also where only the answer said it. */
  onTurn?: (turn: FolderTurn) => void;
  /** Aborted at any time, it ends this clear and no other: after the folder that goes now, or before the first. */
  signal?: AbortSignal;
}

const offerClear = ({ repositoryPath, step, readingId, worktreeIds = null }: BuildOutputPress) => offer('build_output_clear', { repositoryPath, readingId, step, worktreeIds: worktreeIds && [...worktreeIds] });
type Offered = Extract<Awaited<ReturnType<typeof offerClear>>, { kind: 'ok' }>['value'];
type NameOf<Made> = Made extends Offer<infer Name> ? Name : never;

/** The turn of one folder in a clear: `worktreeIds[n]` is whose it is. */
export interface FolderTurn {
  worktreeIds: readonly string[];
  n: number;
  /** `null` as it begins. */
  became: Became<NameOf<Offered>> | null;
}

/** Before any press: Rust says the same of each folder whose turn never came. */
const STOPPED = { kind: 'failed', failure: { code: 'build-output-stopped', class: 'not-now', retry: { kind: 'ask' } } } as const;

/**
 * Clears one step, folder by folder, and answers when the last one is done. The button says it all, so the
 * offer is pressed at once. What it came to is read with `readBuildOutput`, which also tells a page that was
 * reloaded meanwhile.
 */
export async function clearBuildOutput(clear: BuildOutputPress) {
  const offered = await offerClear(clear);
  if (offered.kind !== 'ok') return offered;
  if (clear.signal?.aborted) return STOPPED;
  const { clearId, worktreeIds } = offered.value.shown;
  const stop = () => void stopClearingBuildOutput(clearId);
  clear.signal?.addEventListener('abort', stop, { once: true });
  const ended = new Set<number>();
  const pressed = await press(offered.value, ({ n, became }) => {
    if (became !== null) ended.add(n);
    clear.onTurn?.({ worktreeIds, n, became });
  });
  clear.signal?.removeEventListener('abort', stop);
  if (pressed.kind === 'failed') return pressed;
  worktreeIds.forEach((_, n) => {
    if (!ended.has(n)) clear.onTurn?.({ worktreeIds, n, became: pressed.kind === 'ok' ? (pressed.value[n] ?? { kind: 'unknown' }) : { kind: 'unknown' } });
  });
  return pressed;
}

/** Has Atlas clear by itself under `amount` in this repository; `null` switches that off. */
export async function setBuildOutputRule(repositoryPath: string, amount: Amount | null) {
  const offered = await offer('build_output_rule_set', { repositoryPath, amount });
  return offered.kind === 'ok' ? press(offered.value) : offered;
}

/** What Atlas cleared by itself, and whether a disk runs out all the same. */
export const readRuleNews = () => call('build_output_rule_news', {});

/** Ends a clear that this page did not begin, by the id a read tells of it. For one it began, abort its `signal`. */
export const stopClearingBuildOutput = (clearId: string) => call('build_output_stop', { clearId });
