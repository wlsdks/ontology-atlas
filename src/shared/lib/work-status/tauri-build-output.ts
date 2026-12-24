import type { BuildOutputRead, BuildOutputStep } from '@/shared/contract/work-status';

import { call, type Reply } from '../atlas-client/call';
import { pressAtOnce } from '../atlas-client/press';
import { isWorkStatusAvailable, NO_APP } from './tauri-work-status';

/**
 * The disk and what could be cleared. `readsFigure` as the screen opens, then ask without it: each second
 * while it is measuring or clearing. A figure nobody asks after for 15 seconds is given up.
 */
export function readBuildOutput(repositoryPath: string, readsFigure: boolean): Promise<Reply<BuildOutputRead | null>> {
  return isWorkStatusAvailable() ? call('build_output_read', { repositoryPath, readsFigure }) : Promise.resolve(NO_APP);
}

/**
 * Clears one step, folder by folder, and answers when the last one is done. What it came to is read with
 * `readBuildOutput`, which also tells a page that was reloaded meanwhile.
 */
export const clearBuildOutput = (repositoryPath: string, step: BuildOutputStep) => pressAtOnce('build_output_clear', { repositoryPath, step });

/** Ends a clear after the folder that goes now. */
export const stopClearingBuildOutput = () => call('build_output_stop', {});
