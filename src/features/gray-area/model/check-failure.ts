import type { GrayAreaLeftOut } from '@/shared/lib/project-source/tauri-gray-area';

/** Every reason the native check stops for, and the sentence that says it. */
const FAILURE_OF = {
  binding_missing: 'unconnected',
  binding_invalid: 'record',
  binding_ambiguous: 'record',
  binding_record_invalid: 'recordDamaged',
  binding_record_newer: 'recordNewer',
  binding_unreadable: 'recordUnread',
  binding_identity_changed: 'folderChanged',
  binding_changed: 'changed',
  'vault-root-rejected': 'folderRefused',
  source_missing: 'folderGone',
  'source-root-not-granted': 'codeAccess',
  source_unavailable: 'code',
  source_filename_unsupported: 'fileName',
  source_changed_during_read: 'changed',
  git_unavailable: 'git',
  scope_limit: 'scopeTooLarge',
  scope_no_code: 'noCode',
  scope_invalid: 'scope',
  scope_changed: 'changed',
  changed_during_read: 'changed',
  unsupported_platform: 'platform',
  vault_limit: 'tooLarge',
  graph_limit: 'tooLarge',
  vault_link: 'link',
  vault_unavailable: 'ontology',
  'vault-root-not-granted': 'ontologyAccess',
  reader_refused: 'ontology',
  reader_timeout: 'timeout',
  reader_unavailable: 'program',
  reader_boundary_unavailable: 'program',
} as const;

export const CHECK_CODES: readonly string[] = Object.keys(FAILURE_OF);

/** Which sentence says why a check gave no answer. `unknown` claims nothing about any folder. */
export type CheckFailure = 'documents' | 'unknown' | (typeof FAILURE_OF)[keyof typeof FAILURE_OF];

const failures: ReadonlyMap<string, CheckFailure> = new Map(Object.entries(FAILURE_OF));

/** The failures that connecting the project's code folder, once or once more, ends. */
const CONNECTED_AWAY: ReadonlySet<CheckFailure> = new Set(['unconnected', 'record', 'folderChanged', 'folderRefused', 'folderGone']);
export const endsByConnecting = (failure: CheckFailure): boolean => CONNECTED_AWAY.has(failure);

/** The failures that another choice of concepts may end. */
const CHOSEN_AWAY: ReadonlySet<CheckFailure> = new Set(['scope', 'scopeTooLarge', 'timeout']);
export const endsByChoosing = (failure: CheckFailure): boolean => CHOSEN_AWAY.has(failure);

/**
 * Reads what the native check rejects with: its code, alone, before a detail, or beside the
 * documents it left out. A scope that cannot be read once a document is left out fails because of
 * that document.
 */
export function checkFailure(error: unknown): { failure: CheckFailure; leftOut: readonly GrayAreaLeftOut[] } {
  const told = error && typeof error === 'object' ? error as { code?: unknown; leftOut?: readonly GrayAreaLeftOut[] } : { code: error };
  const leftOut = told.leftOut ?? [];
  const failure = failures.get(String(told.code).split(':', 1)[0]!) ?? 'unknown';
  return { failure: failure === 'scope' && leftOut.length > 0 ? 'documents' : failure, leftOut };
}
