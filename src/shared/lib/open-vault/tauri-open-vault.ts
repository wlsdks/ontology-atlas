import { Channel, invoke, isTauri } from '@tauri-apps/api/core';

import { codedFailure } from '@/shared/lib/failures/failure-code';
import { vaultIndexPreference } from '@/shared/lib/preferences/vault-index-preference';

import {
  type DeskProgress,
  type FilteredSearchRequest,
  type FolderMessage,
  type NameFilterRequest,
  type OpenVaultIdentity,
  type QuestionDeskReply,
  type QuestionDeskRequest,
  type RankDocumentsReply,
  type RankDocumentsRequest,
  type RankProjectsReply,
  type RankProjectsRequest,
  type RequestStamp,
  type SearchReply,
  type SimilarTitleReply,
  type SimilarTitleRequest,
} from './open-vault-protocol';

/**
 * The only caller of the `open_vault_*` commands (`src-tauri/crates/vault-screens/src/open_vault/`). Outside the app a
 * layout request, a name filter, a near-title check, a project or a documents ranking, a question
 * of the desk and an open reject with `no-runtime`.
 */

/**
 * `onMessage`, telling Rust after each row part (`rows`, `changed`) that the page took it: Rust
 * holds the next part while two are out, so a folder's parts never queue in the channel at once.
 */
function takingParts(onMessage: (message: FolderMessage) => void): (message: FolderMessage) => void {
  return (message) => {
    try {
      onMessage(message);
    } finally {
      if (message.type === 'rows' || message.type === 'changed') {
        // A runtime without the command sends the rest unpaced after one wait.
        void invoke('open_vault_part_taken', { openId: message.openId });
      }
    }
  };
}

/**
 * Opens the granted folder at `rootPath` in this window, in place of the one it had, and resolves
 * with the open's identity. Rust reads the folder and sends its rows to `onMessage` in order, which
 * may hear the first of them before this resolves; then every change the folder's watcher sees.
 * `picked` is the folder the person chose in the picker to come here, which Rust then records.
 */
export async function startOpenVault(
  rootPath: string,
  onMessage: (message: FolderMessage) => void,
  picked: string | null = null,
): Promise<OpenVaultIdentity> {
  if (!isTauri()) throw codedFailure('no-runtime');
  // Rust keeps each note's row for the next open only while the derived index is on.
  const keepRows = vaultIndexPreference.read() === 'on';
  return invoke<OpenVaultIdentity>('open_vault_start', { rootPath, keepRows, picked, messages: new Channel<FolderMessage>(takingParts(onMessage)) });
}

/** A file of a folder with no place on disk, sent whole: its time and its bytes as base64. */
export interface SentVaultFile {
  relativePath: string;
  mtimeMs: number;
  bytes: string;
}

/**
 * Opens `files` in this window as a folder, in place of the one it had: Rust holds them in memory
 * until the open ends and reads them as it reads a folder on disk. For the bundled example, which
 * has no folder; nothing of it is written to the computer.
 */
export async function startOpenVaultOfFiles(
  files: readonly SentVaultFile[],
  onMessage: (message: FolderMessage) => void,
): Promise<OpenVaultIdentity> {
  if (!isTauri()) throw codedFailure('no-runtime');
  return invoke<OpenVaultIdentity>('open_vault_start', { files, messages: new Channel<FolderMessage>(takingParts(onMessage)) });
}

/** Asks Rust to send the open folder again under a new revision: the page missed a message. */
export async function resyncOpenVault(openId: number): Promise<void> {
  if (!isTauri()) throw codedFailure('no-runtime');
  await invoke('open_vault_resync', { openId });
}

/**
 * Asks Rust to compare the open folder with the disk for a change its watcher never told. Rust
 * sends what it finds before this resolves with the revision it holds.
 */
export async function checkOpenVault(openId: number): Promise<number> {
  if (!isTauri()) throw codedFailure('no-runtime');
  return invoke<number>('open_vault_check', { openId });
}

/**
 * One keystroke's name search on the revision `request.stamp` names; on the map it may add filters,
 * the filter whose values to count, the shown names an offered row is matched by and the Git look
 * Changed and Code changed are read from, and Rust decides each. Rejects with an `OpenVaultError`
 * code; `cancelled` means a newer search of this window will answer instead.
 */
export function searchOpenVault(request: FilteredSearchRequest): Promise<SearchReply> {
  return invoke<SearchReply>('open_vault_search', { request });
}

/**
 * Lays out the view a request describes and resolves with the reply bytes. Only the layout clients
 * call it (`flat-layout-client.ts`, `view-layout/view-layout-client.ts`), each numbering its views'
 * requests from 1 per page: a newer number cancels this window's older layout of the same view.
 * Rejects with an `OpenVaultError` code, or `no-runtime` outside the app.
 */
export async function requestOpenVaultLayout(body: Uint8Array): Promise<Uint8Array> {
  if (!isTauri()) throw codedFailure('no-runtime');
  return new Uint8Array(await invoke<ArrayBuffer>('open_vault_layout', body));
}

/** One name filter's answer: a flag per entry of the list, in snapshot order (`isKeptAt`). */
export interface NameFilterReply {
  stamp: RequestStamp;
  count: number;
  /** One bit per entry, lowest bit first. */
  bits: Uint8Array;
}

/** Whether the entry at `position` of the filtered list is kept. */
export function isKeptAt(reply: NameFilterReply, position: number): boolean {
  if (position < 0 || position >= reply.count) return false;
  return ((reply.bits[position >> 3] ?? 0) & (1 << (position & 7))) !== 0;
}

const NAME_FILTER_HEAD_BYTES = 16;

/** Reads the reply bytes `name_match::wire::encode_name_filter_reply` writes. */
export function decodeNameFilterReply(bytes: Uint8Array): NameFilterReply {
  if (bytes.length < NAME_FILTER_HEAD_BYTES) throw codedFailure('search-failed');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(12, true);
  if (bytes.length !== NAME_FILTER_HEAD_BYTES + Math.ceil(count / 8)) throw codedFailure('search-failed');
  return {
    stamp: { openId: view.getUint32(0, true), revision: view.getUint32(4, true), request: view.getUint32(8, true) },
    count,
    bits: bytes.subarray(NAME_FILTER_HEAD_BYTES),
  };
}

/**
 * One keystroke of the INDEX (`concepts`) or documents tree (`documents`) filter on the revision
 * `request.stamp` names. Number it with `nextRequestNumber('index-filter')` or
 * `nextRequestNumber('documents-filter')`: each filter cancels only its own older keystrokes.
 * Rejects with an `OpenVaultError` code, or `no-runtime` outside the app.
 */
export async function filterOpenVaultNames(request: NameFilterRequest): Promise<NameFilterReply> {
  if (!isTauri()) throw codedFailure('no-runtime');
  return decodeNameFilterReply(new Uint8Array(await invoke<ArrayBuffer>('open_vault_name_filter', { request })));
}

/**
 * The concept or document (`request.list`) of `request.kind` whose title is equal or close to the one being typed. Rejects with
 * an `OpenVaultError` code, or `no-runtime` outside the app.
 */
export async function findSimilarOpenVaultTitle(request: SimilarTitleRequest): Promise<SimilarTitleReply> {
  if (!isTauri()) throw codedFailure('no-runtime');
  return invoke<SimilarTitleReply>('open_vault_similar_title', { request });
}

/**
 * Ranks the projects of the revision `request.stamp` names. Number requests with
 * `nextRequestNumber('projects')`. Rejects with an `OpenVaultError` code, or `no-runtime` outside
 * the app.
 */
export async function rankOpenVaultProjects(request: RankProjectsRequest): Promise<RankProjectsReply> {
  if (!isTauri()) throw codedFailure('no-runtime');
  return invoke<RankProjectsReply>('open_vault_rank_projects', { request });
}

/** One keystroke of the documents palette, ranked by Rust; the bodies it names are read there, never here. */
export async function rankOpenVaultDocuments(request: RankDocumentsRequest): Promise<RankDocumentsReply> {
  if (!isTauri()) throw codedFailure('no-runtime');
  return invoke<RankDocumentsReply>('open_vault_rank_documents', { request });
}

/**
 * The Library's question desk: Rust reads the pages and sources the request names inside the
 * folder and, for a question, answers its rows. `onProgress` hears how many planned sources have
 * settled; no text of a file it reads crosses unless a row shows it.
 */
export async function askOpenVaultQuestionDesk(
  request: QuestionDeskRequest,
  onProgress: (progress: DeskProgress) => void,
): Promise<QuestionDeskReply> {
  if (!isTauri()) throw codedFailure('no-runtime');
  return invoke<QuestionDeskReply>('open_vault_question_desk', { request, progress: new Channel<DeskProgress>(onProgress) });
}
