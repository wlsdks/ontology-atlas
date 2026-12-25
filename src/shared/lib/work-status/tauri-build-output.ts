import type { Amount, BuildOutputRead, BuildOutputStep } from '@/shared/contract/work-status';

import { offer, press } from '../atlas-client/act';
import { call, type Reply } from '../atlas-client/call';
import { isWorkStatusAvailable, NO_APP } from './tauri-work-status';

/**
 * The disk and what could be cleared. `readsFigure` as the screen opens, then ask without it: each second
 * while it is measuring or clearing. A figure nobody asks after for 15 seconds is given up.
 */
export function readBuildOutput(repositoryPath: string, readsFigure: boolean): Promise<Reply<BuildOutputRead | null>> {
  return isWorkStatusAvailable() ? call('build_output_read', { repositoryPath, readsFigure }) : Promise.resolve(NO_APP);
}

/**
 * Clears one step, folder by folder, and answers when the last one is done. The button says it all, so the
 * offer is pressed at once. What it came to is read with
 * `readBuildOutput`, which also tells a page that was reloaded meanwhile.
 */
export async function clearBuildOutput(repositoryPath: string, step: BuildOutputStep) {
  const offered = await offer('build_output_clear', { repositoryPath, step });
  return offered.kind === 'ok' ? press(offered.value) : offered;
}

/** Has Atlas clear by itself under `amount` in this repository; `null` switches that off. */
export async function setBuildOutputRule(repositoryPath: string, amount: Amount | null) {
  const offered = await offer('build_output_rule_set', { repositoryPath, amount });
  return offered.kind === 'ok' ? press(offered.value) : offered;
}

/**
 * Bytes free on a disk that runs out although Atlas clears by itself; `null` while none does, `undefined`
 * where that is not known.
 */
export async function readDiskRunningOut(): Promise<number | null | undefined> {
  if (!isWorkStatusAvailable()) return null;
  const reply = await call('build_output_runs_out', {});
  return reply.kind === 'ok' ? reply.value.freeBytes : undefined;
}

/** Ends a clear after the folder that goes now. */
export const stopClearingBuildOutput = () => call('build_output_stop', {});
