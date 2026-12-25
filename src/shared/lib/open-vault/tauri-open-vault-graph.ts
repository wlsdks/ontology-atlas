import { invoke, isTauri } from '@tauri-apps/api/core';

import { codedFailure } from '@/shared/lib/failures/failure-code';

import type {
  ChangeBaseline,
  ChangesAnswer,
  ChangesQuestion,
  FirstChangeBaseline,
  FolderHealthAnswer,
  GraphChanges,
  OutwardReach,
  ReachAnswer,
  ReachQuestion,
  ShortPath,
} from './graph-protocol';
import type { OpenVaultIdentity } from './open-vault-protocol';

/**
 * The only caller of `open_vault_reach`, `open_vault_health` and `open_vault_changes`
 * (`src-tauri/crates/vault-screens/src/open_vault/graph_answers.rs`). Each rejects with an `OpenVaultError` code, or
 * `no-runtime` outside the app.
 */
function ask<Answer>(command: string, args: { at: OpenVaultIdentity; question?: unknown }): Promise<Answer> {
  if (!isTauri()) return Promise.reject(codedFailure('no-runtime'));
  return invoke<Answer>(command, args);
}

/** The relations a change travels along, from the concept needed to the one that needs it. */
export const IMPACT_RELATION_TYPES: readonly string[] = ['depends_on'];

function askReach<Ask extends ReachQuestion['ask']>(
  at: OpenVaultIdentity,
  question: Extract<ReachQuestion, { ask: Ask }>,
): Promise<Extract<ReachAnswer, { ask: Ask }>> {
  return ask('open_vault_reach', { at, question });
}

/** The concepts on the map a change to `concept` reaches, one list per hop; `null` for a concept the folder has not. */
export async function dependentsInOpenVault(at: OpenVaultIdentity, concept: string): Promise<string[][] | null> {
  return (await askReach(at, { ask: 'around', concept })).dependents;
}

/** How far the relations of `concept` go, by the domains they reach, named and ordered for `locale`. */
export async function outwardReachInOpenVault(at: OpenVaultIdentity, concept: string, locale: string): Promise<OutwardReach | null> {
  return (await askReach(at, { ask: 'outward', concept, locale })).reach;
}

/** The shortest way between two concepts the map draws; `null` when nothing joins them. */
export async function pathInOpenVault(at: OpenVaultIdentity, from: string, to: string): Promise<ShortPath | null> {
  return (await askReach(at, { ask: 'path', from, to })).path;
}

/** The six checks the MCP server's `health` runs, over the folder held at `at`. */
export function healthOfOpenVault(at: OpenVaultIdentity): Promise<FolderHealthAnswer> {
  return ask('open_vault_health', { at });
}

function askChanges<Ask extends ChangesQuestion['ask']>(
  at: OpenVaultIdentity,
  question: Extract<ChangesQuestion, { ask: Ask }>,
): Promise<Extract<ChangesAnswer, { ask: Ask }>> {
  return ask('open_vault_changes', { at, question });
}

/** The folder as it is now, for the page to store: Rust keeps no baseline. */
export async function markOpenVault(at: OpenVaultIdentity, takenAt: number): Promise<ChangeBaseline> {
  return (await askChanges(at, { ask: 'mark', takenAt })).baseline;
}

/** What changed in the folder since `baseline`. */
export async function changesInOpenVault(at: OpenVaultIdentity, baseline: ChangeBaseline): Promise<GraphChanges> {
  return (await askChanges(at, { ask: 'compare', baseline })).changes;
}

/** A baseline stored in the first form, in the form stored now. The folder at `at` is not read. */
export async function renewBaseline(at: OpenVaultIdentity, first: FirstChangeBaseline): Promise<ChangeBaseline> {
  return (await askChanges(at, { ask: 'renew', first })).baseline;
}
