import { harnessReportOf, type HarnessReport } from '@/entities/agent-files';
import type { AgentFileScan, ScanProgress } from '@/shared/lib/project-source/agent-file-scan-protocol';
import { codedFailure } from '@/shared/lib/failures/failure-code';
import { parseNativeError } from '@/shared/lib/desktop-shell/native-error';

import { askAgentFileScan } from '../../scripts/design/look/agent-file-scan-program.mjs';

/** `scan_agent_files` over a repository held as text, answered by the Rust the app runs. */
export async function scanOf(
  files: Record<string, string>,
  { refused = {}, excludedFolder = null }: { refused?: Record<string, string>; excludedFolder?: string | null } = {},
): Promise<{ scan: AgentFileScan; progress: ScanProgress[] }> {
  const answer = await askAgentFileScan({ files, refused, excludedFolder });
  if ('error' in answer) {
    const { code, detail } = parseNativeError(answer.error);
    throw codedFailure(code ?? 'harness-read-failed', detail || null);
  }
  return answer.ok as { scan: AgentFileScan; progress: ScanProgress[] };
}

/** The Harness tab's report of a repository held as text, from the app's own scan. */
export async function reportOf(
  files: Record<string, string>,
  options: { refused?: Record<string, string>; excludedFolder?: string | null } = {},
): Promise<HarnessReport> {
  return harnessReportOf((await scanOf(files, options)).scan);
}
