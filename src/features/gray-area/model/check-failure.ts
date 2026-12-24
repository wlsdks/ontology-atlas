import type { GrayAreaLeftOut } from '@/shared/lib/project-source/tauri-gray-area';

/** Which sentence says why a check gave no answer. */
export type CheckFailure = 'documents' | 'scope' | 'scopeTooLarge' | 'noCode' | 'platform' | 'tooLarge' | 'ontology' | 'changed' | 'code';

const FAILURE_OF: Readonly<Record<string, CheckFailure>> = {
  scope_limit: 'scopeTooLarge',
  scope_no_code: 'noCode',
  scope_invalid: 'scope',
  unsupported_platform: 'platform',
  vault_limit: 'tooLarge',
  graph_limit: 'tooLarge',
  vault_unavailable: 'ontology',
  reader_refused: 'ontology',
  reader_timeout: 'ontology',
  reader_unavailable: 'ontology',
  reader_boundary_unavailable: 'ontology',
  changed_during_read: 'changed',
  source_changed_during_read: 'changed',
  scope_changed: 'changed',
  binding_changed: 'changed',
};

/**
 * Reads what the native check rejects with: its code, alone or beside the documents it left out. A
 * scope that cannot be read once a document is left out fails because of that document. A code this
 * table does not name is about the connected code folder.
 */
export function checkFailure(error: unknown): { failure: CheckFailure; leftOut: readonly GrayAreaLeftOut[] } {
  const told = error && typeof error === 'object' ? error as { code?: unknown; leftOut?: readonly GrayAreaLeftOut[] } : { code: error };
  const leftOut = told.leftOut ?? [];
  const failure = FAILURE_OF[String(told.code)] ?? 'code';
  return { failure: failure === 'scope' && told.code === 'scope_invalid' && leftOut.length > 0 ? 'documents' : failure, leftOut };
}
