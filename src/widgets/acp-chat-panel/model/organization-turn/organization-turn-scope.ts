import { organizationPathOf, segmentsBelow, type AcpAutoDecision } from '@/features/acp-session';

/** Tool kinds that change no file. */
const READING_KINDS = new Set(['read', 'search', 'fetch', 'think']);

export const OUTSIDE_ORGANIZATION = 'This turn writes only under organization/.';

export interface OrganizationTurnWrite {
  filePath: string | null;
  toolKind: string | null;
}

/**
 * The rule of a turn an organization screen sends to write documents (read the sources, find
 * measures): a write in the folder but outside `organization/` is refused. A write under `organization/` never reaches it (Atlas judges those for every session
 * first), and one outside the folder is left to the app's rules.
 */
export function organizationTurnScope(request: OrganizationTurnWrite, vaultRoot: string): AcpAutoDecision {
  if (!request.filePath || (request.toolKind !== null && READING_KINDS.has(request.toolKind))) return null;
  if (segmentsBelow(vaultRoot, request.filePath) === null) return null;
  if (organizationPathOf(request.filePath, vaultRoot) !== null) return null;
  return { reject: OUTSIDE_ORGANIZATION };
}
