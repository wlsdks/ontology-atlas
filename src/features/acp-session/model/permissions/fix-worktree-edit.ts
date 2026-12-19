import { PATH_ARGUMENT_KEYS, type AcpPermissionRequest } from './permission-request';

/**
 * The file name an edit in a fix's own worktree changes, when it may apply without a card (decision
 * ba95a928): Rust judged its path `allow-inside-fix-worktree`, which only a session started for a
 * fix ever answers, and nothing else in the request names another file. Deleting the worktree undoes
 * it, so no restore point is needed. Null leaves the request to the other rules.
 */
export function fixWorktreeEdit(request: AcpPermissionRequest): string | null {
  if (request.reviewKind !== 'permission' || request.toolKind !== 'edit' || request.cardRequired) return null;
  if (request.pathVerdict !== 'allow-inside-fix-worktree') return null;
  if (request.toolName?.startsWith('mcp__')) return null;
  const filePath = request.filePath;
  if (!filePath?.startsWith('/') || filePath.split('/').includes('..')) return null;
  const named = PATH_ARGUMENT_KEYS.map((key) => request.rawInput[key]).filter((value) => value !== undefined);
  if (!named.every((value) => value === filePath)) return null;
  if ((request.statedPaths ?? []).some((path) => path !== filePath)) return null;
  return filePath.split('/').pop() || null;
}
