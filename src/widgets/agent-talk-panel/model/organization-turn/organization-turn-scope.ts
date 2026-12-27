import { organizationPathOf, segmentsBelow } from '@/features/acp-session';

/** Tool kinds that change no file. */
const READING_KINDS = new Set(['read', 'search', 'fetch', 'think']);

export interface OrganizationTurnWrite {
  filePath: string | null;
  toolKind: string | null;
}

/**
 * Whether a turn an organization screen sends to write documents (read the sources, find measures)
 * writes in the folder but beside `organization/`. The card then says so, and the person answers.
 */
export function isOutsideOrganization(request: OrganizationTurnWrite, vaultRoot: string): boolean {
  if (!request.filePath || (request.toolKind !== null && READING_KINDS.has(request.toolKind))) return false;
  return segmentsBelow(vaultRoot, request.filePath) !== null && organizationPathOf(request.filePath, vaultRoot) === null;
}
