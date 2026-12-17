import { codedFailure, failureCodeOf } from '@/shared/lib/failures/failure-code';

import type { RequestKind } from '../open-vault-protocol';
import { nextRequestNumber } from '../request-number';
import { requestOpenVaultLayout } from '../tauri-open-vault';
import { numberRequest, requestKey, type EncodedRequest, type LayoutGraph } from './graph-wire';
import { decodeHexLayoutReply, encodeHexLayoutRequest, type HexLayoutReply, type HexLayoutRequest } from './hex-layout-wire';
import { decodeTreeLayoutReply, encodeTreeLayoutRequest, type TreeLayoutReply } from './tree-layout-wire';

/** The code of a request a newer one of its view outdated: the newer one answers instead, so nothing is shown. */
export const OUTDATED_LAYOUT = 'outdated';

interface Asked<Reply> {
  key: Uint8Array;
  reply: Promise<Reply>;
}

/** Equal bytes. O(bytes) at worst. */
function sameKey(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let at = 0; at < a.length; at += 1) if (a[at] !== b[at]) return false;
  return true;
}

/**
 * One view's layouts, asked of Rust through `open_vault_layout`. The newest asking is kept with its
 * reply, in flight or answered, so a switch's prediction and the view it opens share one layout; a
 * failed one is forgotten. A request a newer one outdated rejects with `outdated`, the newest one at
 * Rust's deadline with `cancelled`, a reply that cannot be read with `layout-malformed`, and outside
 * the app with `no-runtime`.
 */
function layoutsOf<Request, Reply extends { requestNumber: number }>(
  kind: RequestKind,
  encode: (request: Request) => EncodedRequest,
  decode: (bytes: Uint8Array, ids: readonly string[]) => Reply,
): (request: Request) => Promise<Reply> {
  let newest: Asked<Reply> | null = null;

  const send = async (request: EncodedRequest, number: number, isNewest: () => boolean): Promise<Reply> => {
    let bytes: Uint8Array;
    try {
      bytes = await requestOpenVaultLayout(request.bytes);
    } catch (error) {
      if (!isNewest() && failureCodeOf(error) === 'cancelled') throw codedFailure(OUTDATED_LAYOUT);
      throw error;
    }
    if (!isNewest()) throw codedFailure(OUTDATED_LAYOUT);
    let reply: Reply;
    try {
      reply = decode(bytes, request.ids);
    } catch {
      throw codedFailure('layout-malformed', 'the reply is not a layout reply');
    }
    if (reply.requestNumber !== number) throw codedFailure('layout-malformed', 'the reply answers another request');
    return reply;
  };

  return (request) => {
    let encoded: EncodedRequest;
    try {
      encoded = encode(request);
    } catch (error) {
      return Promise.reject(codedFailure('layout-malformed', error instanceof Error ? error.message : null));
    }
    const key = requestKey(encoded);
    if (newest && sameKey(newest.key, key)) return newest.reply;

    const number = nextRequestNumber(kind);
    numberRequest(encoded, number);
    const isNewest = () => newest === asked;
    const reply = send(encoded, number, isNewest);
    const asked: Asked<Reply> = { key, reply };
    newest = asked;
    reply.catch(() => {
      if (isNewest()) newest = null;
    });
    return reply;
  };
}

/** The hex board of a graph. O(request bytes) to encode and compare. */
export const askHexLayout: (request: HexLayoutRequest) => Promise<HexLayoutReply> = layoutsOf('hex-layout', encodeHexLayoutRequest, decodeHexLayoutReply);

/** The tree of a graph. O(request bytes) to encode and compare. */
export const askTreeLayout: (graph: LayoutGraph) => Promise<TreeLayoutReply> = layoutsOf('tree-layout', encodeTreeLayoutRequest, decodeTreeLayoutReply);
