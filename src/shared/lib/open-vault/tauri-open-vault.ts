import { invoke, isTauri } from '@tauri-apps/api/core';

import { codedFailure } from '@/shared/lib/failures/failure-code';

import { encodeOpenVaultSnapshot } from './encode-snapshot';
import type { GraphSnapshot, OpenVaultIdentity, SearchReply, SearchRequest } from './open-vault-protocol';

/**
 * The only caller of the `open_vault_*` commands (`src-tauri/src/open_vault/`). Outside the app a
 * snapshot send answers `null` and a layout request rejects with `no-runtime`.
 */

let lastSnapshotSent: Promise<unknown> = Promise.resolve();

/**
 * Hands one revision's graph to Rust and resolves with the identity it is now known by. Sends
 * queue behind each other, so Rust numbers revisions in the order the WebView made them. `openId`
 * is the identity's `openId` for the same folder and 0 for a newly opened one.
 */
export function sendOpenVaultSnapshot(openId: number, snapshot: GraphSnapshot): Promise<OpenVaultIdentity | null> {
  if (!isTauri()) return Promise.resolve(null);
  const body = encodeOpenVaultSnapshot(openId, snapshot);
  const sent = lastSnapshotSent.then(() => invoke<OpenVaultIdentity>('open_vault_snapshot', body));
  lastSnapshotSent = sent.catch(() => undefined);
  return sent;
}

/**
 * One keystroke's name search on the revision `request.stamp` names. Rejects with an
 * `OpenVaultError` code; `cancelled` means a newer search of this window will answer instead.
 */
export function searchOpenVault(request: SearchRequest): Promise<SearchReply> {
  return invoke<SearchReply>('open_vault_search', { request });
}

/**
 * Lays out the Flat map a request describes (`flat-layout-wire.ts` writes the body) and resolves
 * with the reply bytes. Only `flat-layout-client.ts` calls it, numbering requests from 1 per page:
 * a newer number cancels this window's older layout. Rejects with an `OpenVaultError` code, or
 * `no-runtime` outside the app.
 */
export async function requestOpenVaultLayout(body: Uint8Array): Promise<Uint8Array> {
  if (!isTauri()) throw codedFailure('no-runtime');
  return new Uint8Array(await invoke<ArrayBuffer>('open_vault_layout', body));
}
