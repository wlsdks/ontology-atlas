import type { Amount, BuildOutputElsewhere, BuildOutputRead, BuildOutputStep } from '@/shared/contract/work-status';

import { offer, press, type Became, type Offer } from '../atlas-client/act';
import { call, type Reply } from '../atlas-client/call';
import { isWorkStatusAvailable, NO_APP } from './tauri-work-status';

/** `space`: how much is free alone. `output`: build output too. `worktrees`: with what each worktree holds, every file of it. */
export type DiskReads = 'space' | 'output' | 'worktrees';

/**
 * The disk and what could be cleared. More than `space` as the screen opens, then `space` alone: each second
 * while it is measuring or clearing. A figure nobody asks after for 15 seconds is given up.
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

const offerClear = (repositoryPath: string, step: BuildOutputStep, worktreeIds: string[] | null) => offer('build_output_clear', { repositoryPath, step, worktreeIds });
type Offered = Extract<Awaited<ReturnType<typeof offerClear>>, { kind: 'ok' }>['value'];
type NameOf<Made> = Made extends Offer<infer Name> ? Name : never;

/** The turn of one folder in a clear: `worktreeIds[n]` is whose it is. */
export interface FolderTurn {
  worktreeIds: readonly string[];
  n: number;
  /** `null` as it begins. */
  became: Became<NameOf<Offered>> | null;
}

/**
 * Clears one step, folder by folder, and answers when the last one is done. The button says it all, so the
 * offer is pressed at once. What it came to is read with
 * `readBuildOutput`, which also tells a page that was reloaded meanwhile. `onTurn` hears how each folder
 * ended, also where only the answer said it. `only`: the ids of the worktrees it may clear; `null` for every one.
 */
export async function clearBuildOutput(repositoryPath: string, step: BuildOutputStep, only: string[] | null = null, onTurn?: (turn: FolderTurn) => void) {
  const offered = await offerClear(repositoryPath, step, only);
  if (offered.kind !== 'ok') return offered;
  if (!onTurn) return press(offered.value);
  const { worktreeIds } = offered.value.shown;
  const ended = new Set<number>();
  const pressed = await press(offered.value, ({ n, became }) => {
    if (became !== null) ended.add(n);
    onTurn({ worktreeIds, n, became });
  });
  if (pressed.kind === 'failed') return pressed;
  worktreeIds.forEach((_, n) => {
    if (!ended.has(n)) onTurn({ worktreeIds, n, became: pressed.kind === 'ok' ? (pressed.value[n] ?? { kind: 'unknown' }) : { kind: 'unknown' } });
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

/** Ends a clear after the folder that goes now. */
export const stopClearingBuildOutput = () => call('build_output_stop', {});
