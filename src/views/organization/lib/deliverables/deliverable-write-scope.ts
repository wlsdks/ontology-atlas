import { segmentsBelow } from '@/features/agent-talk';

import { DELIVERABLE_KINDS } from '../../model/deliverables/deliverable-kinds';
import type { OrganizationTurnWrite } from '@/widgets/agent-talk-panel';

/** Tool kinds that change no file. */
const READING_KINDS = new Set(['read', 'search', 'fetch', 'think']);

/** The names the screen gives a deliverable: `<YYYY-MM-DD>-<kind>.md`, then `-2`, `-3` when taken. */
const DELIVERABLE_NAME = new RegExp(`^\\d{4}-\\d{2}-\\d{2}-(?:${DELIVERABLE_KINDS.join('|')})(?:-(?:[2-9]|[1-9]\\d+))?\\.md$`);

/** Whether `name` is one the screen would give a deliverable. */
export function isDeliverableName(name: string): boolean {
  return DELIVERABLE_NAME.test(name);
}

/**
 * Whether a deliverable turn writes in the folder but beside `deliverables/<date>-<kind>[-<n>].md`,
 * the names the screen makes: other files under `deliverables/` included. The card then says so, and
 * the person answers.
 */
export function isOutsideDeliverables(
  request: OrganizationTurnWrite,
  vaultRoot: string,
  /**
   * The file a shape fix rewrites, vault-relative, when its name is not one the screen makes: a
   * Markdown file directly under `deliverables/` that the crate judges (not `_` or `.` first).
   */
  target: string | null = null,
): boolean {
  if (!request.filePath || (request.toolKind !== null && READING_KINDS.has(request.toolKind))) return false;
  const segments = segmentsBelow(vaultRoot, request.filePath);
  if (segments === null) return false;
  if (segments.length !== 2 || segments[0]!.normalize('NFC').toLowerCase() !== 'deliverables') return true;
  const name = segments[1]!;
  const isTarget = target === `deliverables/${name}` && name.endsWith('.md') && name.length > 3 && !/^[_.]/.test(name);
  return !isDeliverableName(name) && !isTarget;
}
