import { codedFailure, failureCodeOf } from '@/shared/lib/failures/failure-code';

import {
  decodeFlatLayoutReply,
  encodeFlatLayoutRequest,
  flatLayoutRequestKey,
  type FlatLayoutReply,
  type FlatLayoutRequest,
} from './flat-layout-wire';
import { requestOpenVaultLayout } from './tauri-open-vault';

/** Where a Flat map's layout comes from: Rust in the app, positions written ahead of time elsewhere. */
export type FlatLayoutSource = (request: FlatLayoutRequest) => Promise<FlatLayoutReply>;

/** Settled replies kept for a request of the same picture, the newest last. */
const KEPT_REPLIES = 4;

interface Asked {
  key: Uint8Array;
  number: number;
  reply: Promise<FlatLayoutReply>;
}

/** Equal bytes, compared from the length down. O(bytes) at worst. */
function sameKey(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let k = 0; k < a.length; k += 1) if (a[k] !== b[k]) return false;
  return true;
}

/** The page's newest number sent; Rust refuses a number not above the last one of the window. */
let newestNumber = 0;
const inFlight: Asked[] = [];
const kept: { key: Uint8Array; reply: FlatLayoutReply }[] = [];

function keep(key: Uint8Array, reply: FlatLayoutReply): void {
  const at = kept.findIndex((entry) => sameKey(entry.key, key));
  if (at >= 0) kept.splice(at, 1);
  kept.push({ key, reply });
  if (kept.length > KEPT_REPLIES) kept.shift();
}

/** Bytes 1 to 4 of a request hold its number (`flat-layout-wire.ts`). */
const NUMBER_AT = 1;

/**
 * The code of a request a newer one of the page outdated. Rust answers it `cancelled`, as it answers
 * the newest one at its deadline; only the deadline is a failure to show.
 */
const OUTDATED = 'outdated';

async function send(bytes: Uint8Array, ids: readonly string[], number: number, key: Uint8Array): Promise<FlatLayoutReply> {
  let replyBytes: Uint8Array;
  try {
    replyBytes = await requestOpenVaultLayout(bytes);
  } catch (error) {
    if (number < newestNumber && failureCodeOf(error) === 'cancelled') throw codedFailure(OUTDATED);
    throw error;
  }
  let reply: FlatLayoutReply;
  try {
    reply = decodeFlatLayoutReply(replyBytes, ids);
  } catch {
    throw codedFailure('layout-malformed', 'the reply is not a layout reply');
  }
  if (reply.requestNumber !== number) throw codedFailure('layout-malformed', 'the reply answers another request');
  if (number < newestNumber) throw codedFailure(OUTDATED);
  if (reply.outcome === 'settled') keep(key, reply);
  return reply;
}

/**
 * The app's source: asks Rust through `open_vault_layout`. The page numbers what it sends from 1,
 * in place of the number a request carries, so a reply carries the page's number. A request for
 * the picture of the newest one in flight shares its answer, so the map and a morph's prediction
 * never cancel each other; the last settled replies answer a repeat at once; a request older than the
 * newest number sent rejects with `outdated`, and the newest one cut off at Rust's deadline with
 * `cancelled`. Rejects with Rust's code, `layout-malformed` for a reply it cannot read, or
 * `no-runtime` outside the app. O(request bytes) to encode and find its picture.
 */
export const askRustForFlatLayout: FlatLayoutSource = (request) => {
  const { bytes, ids } = encodeFlatLayoutRequest(request);
  const key = flatLayoutRequestKey(bytes);
  const hit = kept.find((entry) => sameKey(entry.key, key));
  if (hit) {
    keep(hit.key, hit.reply);
    return Promise.resolve(hit.reply);
  }
  // Only the newest request is still answered; an outdated one of the same picture is asked again.
  const shared = inFlight.find((entry) => entry.number === newestNumber && sameKey(entry.key, key));
  if (shared) return shared.reply;

  newestNumber += 1;
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).setUint32(NUMBER_AT, newestNumber, true);
  const reply = send(bytes, ids, newestNumber, key).finally(() => {
    inFlight.splice(inFlight.findIndex((entry) => entry.key === key), 1);
  });
  inFlight.push({ key, number: newestNumber, reply });
  return reply;
};
