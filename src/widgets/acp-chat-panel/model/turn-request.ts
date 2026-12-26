import { ownValue } from '@/shared/lib/own-value';

import type { AcpTurnRequest, AcpTurnRequestAction } from '../ui/chat-panel/chat-panel-props';

interface RequestFacts {
  title: string | null;
  toolKind: string | null;
  filePath: string | null;
  reviewKind: 'permission' | 'ontology-write';
  statedChanges?: readonly { path: string | null }[];
}

/** The one file the diffs name, for an agent that draws a diff and names no file. */
function onlyDrawnFile(changes: RequestFacts['statedChanges'] = []): string | null {
  const paths = new Set(changes.map((change) => change.path));
  return paths.size === 1 ? [...paths][0]! : null;
}

const ACTION_BY_KIND: Readonly<Record<string, AcpTurnRequestAction>> = {
  edit: 'edit',
  move: 'edit',
  delete: 'delete',
  execute: 'execute',
  read: 'read',
  search: 'read',
  fetch: 'read',
};

function folderRelative(path: string, vaultRoot: string | null): string {
  const normalized = path.replaceAll('\\', '/');
  const root = vaultRoot?.replaceAll('\\', '/').replace(/\/+$/, '') ?? null;
  return root && normalized.startsWith(`${root}/`) ? normalized.slice(root.length + 1) : path;
}

export function turnRequestOf(request: RequestFacts, vaultRoot: string | null): AcpTurnRequest {
  const title = request.title?.trim() || null;
  if (request.reviewKind === 'ontology-write') return { action: 'ontology', target: title };
  const action = ownValue(ACTION_BY_KIND, request.toolKind?.trim().toLowerCase() ?? '') ?? 'unknown';
  if (action === 'unknown' || action === 'execute') return { action, target: title };
  const file = request.filePath ?? (action === 'edit' ? onlyDrawnFile(request.statedChanges) : null);
  return { action, target: file ? folderRelative(file, vaultRoot) : title, namesFile: Boolean(file) };
}
