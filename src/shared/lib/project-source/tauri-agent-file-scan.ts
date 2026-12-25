import { Channel, invoke, isTauri } from '@tauri-apps/api/core';

import { parseNativeError } from '@/shared/lib/desktop-shell/native-error';
import { codedFailure } from '@/shared/lib/failures/failure-code';

import type { AgentFileScan, ScanProgress } from './agent-file-scan-protocol';

/**
 * The app's one pass over the repository bound to a project, or with `null` the one opened around a
 * map that has no connection recorded, else the vault when it is code itself (`src-tauri/crates/agent-harness/src/agent_files`). The page sends the vault and
 * the project, never a source path; a path refused on its own comes back
 * in `skipped`, and a refusal of the whole source rejects with its code.
 */
export async function scanAgentFiles(
  vaultPath: string,
  projectSlug: string | null,
  onProgress: (progress: ScanProgress) => void,
): Promise<AgentFileScan> {
  if (!isTauri()) throw codedFailure('harness-bridge-unavailable');
  const progress = new Channel<ScanProgress>(onProgress);
  try {
    return await invoke<AgentFileScan>('scan_agent_files', { vaultPath, projectSlug, progress });
  } catch (error) {
    const { code, detail, raw } = parseNativeError(error);
    throw codedFailure(code ?? 'harness-read-failed', (code ? detail : raw) || null);
  }
}
