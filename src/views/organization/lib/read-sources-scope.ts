import { organizationPathOf, segmentsBelow, type AcpAutoDecision } from '@/features/acp-session';

/** Tool kinds that change no file. */
const READING_KINDS = new Set(['read', 'search', 'fetch', 'think']);

export const OUTSIDE_ORGANIZATION = 'This turn writes only under organization/.';

export interface ReadSourcesScopeRequest {
  filePath: string | null;
  toolKind: string | null;
}

/**
 * The read-the-sources turn's own rule: a write in the folder but outside `organization/` is
 * refused. A write under `organization/` never reaches it (Atlas judges those for every session
 * first), and one outside the folder is left to the app's rules.
 */
export function readSourcesScope(request: ReadSourcesScopeRequest, vaultRoot: string): AcpAutoDecision {
  if (!request.filePath || (request.toolKind !== null && READING_KINDS.has(request.toolKind))) return null;
  if (segmentsBelow(vaultRoot, request.filePath) === null) return null;
  if (organizationPathOf(request.filePath, vaultRoot) !== null) return null;
  return { reject: OUTSIDE_ORGANIZATION };
}
