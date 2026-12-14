import type { HarnessReport, HarnessScanPort } from '@/entities/agent-files';
import { parseNativeError } from '@/shared/lib/desktop-shell/native-error';
import { toErrorMessage } from '@/shared/lib/failures/error-message';
import { codedFailure } from '@/shared/lib/failures/failure-code';
import {
  harnessSourcePathExists,
  listHarnessSourceDirectory,
  readHarnessSourceText,
} from '@/shared/lib/project-source/tauri-harness-source';

const ABSENT_AS_DIRECTORY = new Set(['harness-path-missing', 'harness-not-a-directory']);
const ABSENT_AS_TEXT = new Set(['harness-path-missing', 'harness-not-a-file']);

/**
 * Refusals of one path inside a readable root (`src-tauri/src/harness_source`): the scan reads
 * past them. Every other code (binding, grant, root, platform) means nothing can be read.
 */
const SKIP_REASONS: ReadonlyMap<string, HarnessReport['skipped'][number]['reason']> = new Map([
  ['harness-path-not-allowed', 'not-allowed'],
  ['harness-path-invalid', 'not-allowed'],
  ['harness-path-denied', 'secret'],
  ['harness-file-too-large', 'too-large'],
  ['harness-listing-too-large', 'too-large'],
  ['harness-not-text', 'not-text'],
  ['harness-path-changed', 'changed'],
  ['harness-read-failed', 'unreadable'],
]);

function refuse(error: unknown, relativePath: string): never {
  const raw = toErrorMessage(error) ?? String(error);
  throw codedFailure(
    parseNativeError(error).code ?? 'harness-read-failed',
    `${relativePath || '.'}: ${raw}`,
  );
}

/** The root itself is never skipped: refusing it leaves nothing to read. */
function absentSkippedOrThrow(error: unknown, relativePath: string, absent: ReadonlySet<string>) {
  const code = parseNativeError(error).code;
  if (code && absent.has(code)) return null;
  const reason = code && relativePath !== '' ? SKIP_REASONS.get(code) : undefined;
  if (reason) return { skipped: reason };
  return refuse(error, relativePath);
}

export function bridgePort(source: { vaultRoot: string; projectSlug: string }): HarnessScanPort {
  const { vaultRoot, projectSlug } = source;
  return {
    async listDir(relativePath) {
      try {
        return await listHarnessSourceDirectory(vaultRoot, projectSlug, relativePath);
      } catch (error) {
        return absentSkippedOrThrow(error, relativePath, ABSENT_AS_DIRECTORY);
      }
    },
    async readText(relativePath) {
      try {
        return await readHarnessSourceText(vaultRoot, projectSlug, relativePath);
      } catch (error) {
        return absentSkippedOrThrow(error, relativePath, ABSENT_AS_TEXT);
      }
    },
    async pathExists(relativePath) {
      try {
        return await harnessSourcePathExists(vaultRoot, projectSlug, relativePath);
      } catch (error) {
        return refuse(error, relativePath);
      }
    },
  };
}
