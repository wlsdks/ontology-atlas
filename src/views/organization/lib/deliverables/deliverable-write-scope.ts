import { segmentsBelow, type AcpAutoDecision } from '@/features/acp-session';

import { DELIVERABLE_KINDS } from '../../model/deliverables/deliverable-kinds';
import type { ReadSourcesScopeRequest } from '../read-sources-scope';

/** Tool kinds that change no file. */
const READING_KINDS = new Set(['read', 'search', 'fetch', 'think']);

export const OUTSIDE_DELIVERABLES = 'This turn writes only deliverables/<date>-<kind>.md, or with -2, -3 when that name is taken.';

/** The names the screen gives a deliverable: `<YYYY-MM-DD>-<kind>.md`, then `-2`, `-3` when taken. */
const DELIVERABLE_NAME = new RegExp(`^\\d{4}-\\d{2}-\\d{2}-(?:${DELIVERABLE_KINDS.join('|')})(?:-(?:[2-9]|[1-9]\\d+))?\\.md$`);

/** Whether `name` is one the screen would give a deliverable. */
export function isDeliverableName(name: string): boolean {
  return DELIVERABLE_NAME.test(name);
}

/**
 * A deliverable turn's own rule: in the folder it writes only `deliverables/<date>-<kind>[-<n>].md`,
 * the names the screen makes, so every write it lets through is one the crate judges (`## Mine`
 * stays the person's, `kind:` is refused). Anything else in the folder is refused, other files under
 * `deliverables/` included; a write outside the folder is left to the app's rules.
 */
export function deliverableWriteScope(
  request: ReadSourcesScopeRequest,
  vaultRoot: string,
  /**
   * The file a shape fix rewrites, vault-relative, when its name is not one the screen makes: a
   * Markdown file directly under `deliverables/` that the crate judges (not `_` or `.` first).
   */
  target: string | null = null,
): AcpAutoDecision {
  if (!request.filePath || (request.toolKind !== null && READING_KINDS.has(request.toolKind))) return null;
  const segments = segmentsBelow(vaultRoot, request.filePath);
  if (segments === null) return null;
  if (segments.length !== 2 || segments[0]!.normalize('NFC').toLowerCase() !== 'deliverables') return { reject: OUTSIDE_DELIVERABLES };
  const name = segments[1]!;
  if (isDeliverableName(name)) return null;
  if (target === `deliverables/${name}` && name.endsWith('.md') && name.length > 3 && !/^[_.]/.test(name)) return null;
  return { reject: OUTSIDE_DELIVERABLES };
}
