import { Channel, invoke, isTauri } from '@tauri-apps/api/core';

import { codedFailure } from '@/shared/lib/failures/failure-code';

import { encodeOpenVaultSnapshot } from './encode-snapshot';
import { encodeOpenVaultChange, type GraphSnapshotChange } from './encode-snapshot-change';
import {
  SNAPSHOT_BYTES_MAX,
  type DeskProgress,
  type GraphSnapshot,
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
  type SearchRequest,
  type SimilarTitleReply,
  type SimilarTitleRequest,
} from './open-vault-protocol';

/**
 * The only caller of the `open_vault_*` commands (`src-tauri/src/open_vault/`). Outside the app a
 * snapshot send answers `null`; a layout request, a name filter, a near-title check, a project or a documents
 * ranking and a question of the desk reject with `no-runtime`.
 */

let lastSnapshotSent: Promise<unknown> = Promise.resolve();

/** A revision Rust took, and how much was sent for it. */
export interface SentSnapshot {
  identity: OpenVaultIdentity;
  bytes: number;
}

/**
 * Hands one revision's graph to Rust whole and resolves with the identity it is now known by. Sends
 * queue behind each other, so Rust numbers revisions in the order the WebView made them. `openId`
 * is the identity's `openId` for the same folder and 0 for a newly opened one.
 */
export function sendOpenVaultSnapshot(openId: number, snapshot: GraphSnapshot): Promise<SentSnapshot | null> {
  if (!isTauri()) return Promise.resolve(null);
  return sendBody(encodeOpenVaultSnapshot(openId, snapshot));
}

/**
 * Hands Rust the revision after `base` as what differs from it, in the same queue. Refused as
 * `stale-open` or `stale-revision` when Rust holds another, and as `snapshot-malformed` when the
 * result would be more than one snapshot may hold; `base` then still answers.
 */
export function sendOpenVaultChange(base: OpenVaultIdentity, change: GraphSnapshotChange): Promise<SentSnapshot | null> {
  if (!isTauri()) return Promise.resolve(null);
  return sendBody(encodeOpenVaultChange(base, change));
}

function sendBody(body: Uint8Array): Promise<SentSnapshot> {
  // Rust refuses it unread; copying it across the bridge first would only cost the main thread.
  if (body.length > SNAPSHOT_BYTES_MAX) return Promise.reject(codedFailure('snapshot-malformed'));
  const sent = lastSnapshotSent.then(() => invoke<OpenVaultIdentity>('open_vault_snapshot', body));
  lastSnapshotSent = sent.catch(() => undefined);
  return sent.then((identity) => ({ identity, bytes: body.length }));
}

/**
 * One keystroke's name search on the revision `request.stamp` names. Rejects with an
 * `OpenVaultError` code; `cancelled` means a newer search of this window will answer instead.
 */
export function searchOpenVault(request: SearchRequest): Promise<SearchReply> {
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
