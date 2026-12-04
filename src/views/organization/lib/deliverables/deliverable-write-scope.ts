import { segmentsBelow, type AcpAutoDecision } from '@/features/acp-session';

import type { ReadSourcesScopeRequest } from '../read-sources-scope';

/** Tool kinds that change no file. */
const READING_KINDS = new Set(['read', 'search', 'fetch', 'think']);

export const OUTSIDE_DELIVERABLES = 'This turn writes only a file directly under deliverables/.';

/**
 * A deliverable turn's own rule: a write in the folder that is not a file directly under
 * `deliverables/` is refused. Atlas judges that file itself for every session first (`## Mine`
 * stays the person's); a write outside the folder is left to the app's rules.
 */
export function deliverableWriteScope(request: ReadSourcesScopeRequest, vaultRoot: string): AcpAutoDecision {
  if (!request.filePath || (request.toolKind !== null && READING_KINDS.has(request.toolKind))) return null;
  const segments = segmentsBelow(vaultRoot, request.filePath);
  if (segments === null) return null;
  if (segments.length === 2 && segments[0]!.normalize('NFC').toLowerCase() === 'deliverables' && !segments.includes('..')) return null;
  return { reject: OUTSIDE_DELIVERABLES };
}
