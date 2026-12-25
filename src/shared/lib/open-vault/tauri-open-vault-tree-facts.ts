import { invoke, isTauri } from '@tauri-apps/api/core';

import { codedFailure } from '@/shared/lib/failures/failure-code';

import type { OpenVaultIdentity } from './open-vault-protocol';
import type {
  CodeReach,
  ConceptIndex,
  FolderOrder,
  ListedFolder,
  OutlineOf,
  OpenedFolder,
  ProjectOutline,
  ProjectFacts,
  ReaderLanguage,
  RealmFacts,
  RelatedNote,
  TreeFactsQuestion,
  TreeFactsReply,
  VaultMapSummary,
} from './tree-facts-protocol';

/** The only caller of `open_vault_tree_facts` (`src-tauri/crates/vault-screens/src/open_vault/tree_facts.rs`). */
function askTreeFacts<List extends TreeFactsQuestion['list']>(
  at: OpenVaultIdentity,
  question: Extract<TreeFactsQuestion, { list: List }>,
): Promise<Extract<TreeFactsReply, { list: List }>> {
  if (!isTauri()) return Promise.reject(codedFailure('no-runtime'));
  return invoke('open_vault_tree_facts', { at, question });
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

/** What a question of `list` asks beside its list and language. */
type Asked<List extends TreeFactsQuestion['list']> = Omit<Extract<TreeFactsQuestion, { list: List }>, 'list' | 'language'>;

/** The languages Rust has an alphabet for are the app's own; any other reads as English. */
function readerLanguage(locale: string): ReaderLanguage {
  return locale === 'ko' || locale === 'ja' || locale === 'zh' ? locale : 'en';
}

/** The map's index of the folder held at `at`, and the counts beside it. */
export async function conceptIndexOfOpenVault(at: OpenVaultIdentity, locale: string): Promise<ConceptIndex> {
  return (await askTreeFacts(at, { list: 'concept-index', language: readerLanguage(locale) })).index;
}

/** One domain or project opened on its own; `null` when the index lists no such concept. */
export async function realmOfOpenVault(at: OpenVaultIdentity, locale: string, realm: Asked<'realm'>): Promise<RealmFacts | null> {
  return (await askTreeFacts(at, { list: 'realm', language: readerLanguage(locale), ...realm })).realm;
}

/** What one project holds, as its page counts and lists it. */
export async function projectOfOpenVault(at: OpenVaultIdentity, locale: string, project: Asked<'project'>): Promise<ProjectFacts> {
  return (await askTreeFacts(at, { list: 'project', language: readerLanguage(locale), ...project })).project;
}

/** The folders of the documents tree whose rows the asked order moves. */
export async function documentsOrderOfOpenVault(at: OpenVaultIdentity, locale: string, order: Asked<'documents'>): Promise<FolderOrder[]> {
  return (await askTreeFacts(at, { list: 'documents', language: readerLanguage(locale), ...order })).folders;
}

/** The folder's map as its row on the first screen keeps it. */
export async function mapSummaryOfOpenVault(at: OpenVaultIdentity): Promise<VaultMapSummary> {
  return (await askTreeFacts(at, { list: 'map-summary' })).summary;
}

/**
 * What a folder no window has open holds, for its row on the first screen. Rejects with
 * `vault-root-not-granted` for a folder the person gave no access to, or `folder-unreadable`.
 */
export function readListedFolder(rootPath: string): Promise<ListedFolder> {
  if (!isTauri()) return Promise.reject(codedFailure('no-runtime'));
  return invoke('read_listed_folder', { rootPath });
}

/**
 * What a folder a person picked is, by what its notes say and the source files in it, and the
 * project its map stands in when the person opened that too. Rejects as
 * `readListedFolder` does.
 */
export function readPickedFolder(rootPath: string): Promise<OpenedFolder> {
  if (!isTauri()) return Promise.reject(codedFailure('no-runtime'));
  return invoke('read_picked_folder', { rootPath });
}

/**
 * Whether the API-key agent's server can read the code of the map at `rootPath`, and the project
 * the map stands in when the person opened that too. Rejects with `vault-root-not-granted` or
 * `vault-path-unresolvable`.
 */
export function readCodeReach(rootPath: string): Promise<CodeReach> {
  if (!isTauri()) return Promise.reject(codedFailure('no-runtime'));
  return invoke('read_code_reach', { rootPath });
}

/**
 * The folders that hold a project's source, or a notes folder's notes, fullest first. Rejects with
 * `source-root-not-granted` for a project the person gave no access to, or `folder-unreadable`.
 */
export function readProjectOutline(rootPath: string, of: OutlineOf): Promise<ProjectOutline> {
  if (!isTauri()) return Promise.reject(codedFailure('no-runtime'));
  return invoke('read_project_outline', { rootPath, of });
}
