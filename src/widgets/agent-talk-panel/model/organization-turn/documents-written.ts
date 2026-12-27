import { organizationPathOf, type TalkEvent } from '@/features/agent-talk';

import { toolPathInFolder } from './tool-path';

/**
 * The slug of the organization document `path` names, or null for anything else: a file outside
 * `organization/`, one that is not Markdown, or the folder's own `_template.md` and `_log.md`.
 */
export function organizationDocumentSlug(path: string | null, vaultRoot: string): string | null {
  if (!path) return null;
  const relative = organizationPathOf(path, vaultRoot);
  if (relative === null || !/\.md$/i.test(relative)) return null;
  const name = relative.slice(relative.lastIndexOf('/') + 1);
  if (name.startsWith('_')) return null;
  return relative.slice(0, -'.md'.length).normalize('NFC');
}

/** The organization document a finished file edit wrote, or null when it wrote none. */
export function organizationDocumentWritten(event: Extract<TalkEvent, { kind: 'tool' }>, vaultRoot: string): string | null {
  if (event.status !== 'completed' || event.toolKind.trim().toLowerCase() !== 'edit') return null;
  return organizationDocumentSlug(toolPathInFolder(event.rawInput, vaultRoot), vaultRoot);
}
