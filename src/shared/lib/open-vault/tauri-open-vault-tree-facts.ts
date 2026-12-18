import { invoke, isTauri } from '@tauri-apps/api/core';

import { codedFailure } from '@/shared/lib/failures/failure-code';

import type { OpenVaultIdentity } from './open-vault-protocol';
import type { RelatedNote, TreeFactsQuestion, TreeFactsReply } from './tree-facts-protocol';

/** The only caller of `open_vault_tree_facts` (`src-tauri/src/open_vault/tree_facts.rs`). */
function askTreeFacts(at: OpenVaultIdentity, question: TreeFactsQuestion): Promise<TreeFactsReply> {
  if (!isTauri()) return Promise.reject(codedFailure('no-runtime'));
  return invoke<TreeFactsReply>('open_vault_tree_facts', { at, question });
}

/**
 * The notes about one project in the folder held at `at`, the surest first. Rejects with an
 * `OpenVaultError` code, or `no-runtime` outside the app.
 */
export async function relatedNotesOfOpenVault(
  at: OpenVaultIdentity,
  project: Omit<Extract<TreeFactsQuestion, { list: 'related-notes' }>, 'list'>,
): Promise<RelatedNote[]> {
  return (await askTreeFacts(at, { list: 'related-notes', ...project })).notes;
}
