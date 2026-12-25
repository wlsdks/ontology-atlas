import { invoke, isTauri } from '@tauri-apps/api/core';

import { parseNativeError } from '@/shared/lib/desktop-shell/native-error';
import { codedFailure } from '@/shared/lib/failures/failure-code';

import type { ExperimentRecords, ExperimentText } from './agent-file-scan-protocol';

export type { ExperimentRecord, ExperimentRecords, ExperimentText, RecordNotRead, Verdict } from './agent-file-scan-protocol';

async function ask<T>(command: string, args: Record<string, unknown>): Promise<T> {
  if (!isTauri()) throw codedFailure('harness-bridge-unavailable');
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    const { code, detail, raw } = parseNativeError(error);
    throw codedFailure(code ?? 'harness-read-failed', (code ? detail : raw) || null);
  }
}

/**
 * Harness › Experiments' list from the repository bound to a project (`src-tauri/crates/agent-harness/src/agent_files`):
 * each declared record's fields, never its text. The page sends the vault and the project, never a
 * source path; a repository with no `docs/experiments` answers an empty list.
 */
export function readHarnessExperiments(vaultPath: string, projectSlug: string): Promise<ExperimentRecords> {
  return ask<ExperimentRecords>('read_harness_experiments', { vaultPath, projectSlug });
}

/** The text of the one selected record, by its file name in `docs/experiments`. */
export function readHarnessExperimentText(vaultPath: string, projectSlug: string, file: string): Promise<ExperimentText> {
  return ask<ExperimentText>('read_harness_experiment_text', { vaultPath, projectSlug, file });
}
