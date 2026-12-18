import { codedFailure, failureCodeOf } from '@/shared/lib/failures/failure-code';

import { decodeFlatLayoutReply, writeFlatSettings, type FlatLayoutReply, type FlatLayoutSettings } from './flat-layout-wire';
import { sendAboutMap, type MapAnswered } from './view-layout/map-model-client';
import { FLAT_VIEW, numberRequest, sameBytes, writeMapRequest, type ViewPart } from './view-layout/map-wire';

/** One Flat layout to ask: of the folder `about` names, or of the concepts `only` names. */
export interface FlatLayoutRequest extends FlatLayoutSettings {
  about: MapAnswered;
  only: readonly string[] | null;
}

/** Where a Flat map's layout comes from: Rust in the app, the program beside the tests. */
export type FlatLayoutSource = (request: FlatLayoutRequest) => Promise<FlatLayoutReply>;

/** Settled replies kept for a request of the same picture, the newest last. */
const KEPT_REPLIES = 4;

/** What decides a request's picture: what the folder says, the concepts drawn of it, and how it is laid out. */
interface PictureKey {
  picture: object;
  only: readonly number[] | null;
  part: ViewPart;
}

/** A request out; its number rises when it is asked again at the folder's newer revision. */
interface Sent {
  key: PictureKey;
  number: number;
}

function sameList<Item>(a: readonly Item[], b: readonly Item[]): boolean {
  return a.length === b.length && a.every((item, at) => item === b[at]);
}

function sameKey(a: PictureKey, b: PictureKey): boolean {
  return a.picture === b.picture
    && (a.only === b.only || (a.only !== null && b.only !== null && sameList(a.only, b.only)))
    && sameBytes(a.part.bytes, b.part.bytes)
    && sameList(a.part.beside, b.part.beside);
}

/** Whether two requests ask for the same picture from different pins, so the answer of one is the other's. O(the settings). */
export function sameFlatPicture(a: FlatLayoutRequest, b: FlatLayoutRequest): boolean {
  const unpinned = ({ about, only, ...settings }: FlatLayoutRequest): PictureKey =>
    ({ picture: about.picture, only: only && only.flatMap((id) => about.places.get(id) ?? []), part: writeFlatSettings(about.places, { ...settings, pins: null }) });
  return sameKey(unpinned(a), unpinned(b));
}

/** The page's newest number sent; Rust refuses a number not above the last one of the window. */
let newestNumber = 0;
const inFlight: { sent: Sent; reply: Promise<FlatLayoutReply> }[] = [];
const kept: { key: PictureKey; reply: FlatLayoutReply }[] = [];

function keep(key: PictureKey, reply: FlatLayoutReply): void {
  const at = kept.findIndex((entry) => sameKey(entry.key, key));
  if (at >= 0) kept.splice(at, 1);
  kept.push({ key, reply });
  if (kept.length > KEPT_REPLIES) kept.shift();
}

/**
 * The code of a request a newer one of the page outdated. Rust answers it `cancelled`, as it answers
 * the newest one at its deadline; only the deadline is a failure to show.
 */
const OUTDATED = 'outdated';

async function send({ graph }: MapAnswered, sent: Sent): Promise<FlatLayoutReply> {
  const { key } = sent;
  let replyBytes: Uint8Array;
  let asked = false;
  try {
    replyBytes = await sendAboutMap(graph, (held) => {
      if (asked) {
        // Asked again at the folder's newer revision, which takes a number above the refused one's.
        if (sent.number < newestNumber) throw codedFailure(OUTDATED);
        newestNumber += 1;
        sent.number = newestNumber;
      }
      asked = true;
      const bytes = writeMapRequest(FLAT_VIEW, graph, held, key.only, key.part);
      numberRequest(bytes, sent.number);
      return bytes;
    });
  } catch (error) {
    if (sent.number < newestNumber && failureCodeOf(error) === 'cancelled') throw codedFailure(OUTDATED);
    throw error;
  }
  let reply: FlatLayoutReply;
  try {
    reply = decodeFlatLayoutReply(replyBytes, [...graph.nodes.map((node) => node.id), ...key.part.beside]);
  } catch {
    throw codedFailure('layout-malformed', 'the reply is not a layout reply');
  }
  if (reply.requestNumber !== sent.number) throw codedFailure('layout-malformed', 'the reply answers another request');
  if (sent.number < newestNumber) throw codedFailure(OUTDATED);
  if (reply.outcome === 'settled') keep(key, reply);
  return reply;
}

/**
 * The app's source: asks Rust through `open_vault_layout`, the page numbering what it sends from 1.
 * A request for the picture of the newest one in flight shares its answer, so the map and a morph's
 * prediction never cancel each other; the last settled replies answer a repeat at once, after a save
 * that changed no relation and no name's room among them; a request older than the newest number sent
 * rejects with `outdated`, and the newest one cut off at Rust's deadline with `cancelled`. Rejects
 * with Rust's code, `layout-malformed` for a reply it cannot read, or `no-runtime` outside the app.
 * O(the settings) to write and find its picture.
 */
export const askRustForFlatLayout: FlatLayoutSource = ({ about, only, ...settings }) => {
  const key: PictureKey = {
    picture: about.picture,
    only: only && only.flatMap((id) => about.places.get(id) ?? []),
    part: writeFlatSettings(about.places, settings),
  };
  const hit = kept.find((entry) => sameKey(entry.key, key));
  if (hit) {
    keep(hit.key, hit.reply);
    return Promise.resolve(hit.reply);
  }
  // Only the newest request is still answered; an outdated one of the same picture is asked again.
  const shared = inFlight.find(({ sent }) => sent.number === newestNumber && sameKey(sent.key, key));
  if (shared) return shared.reply;

  newestNumber += 1;
  const sent: Sent = { key, number: newestNumber };
  const reply = send(about, sent).finally(() => {
    inFlight.splice(inFlight.findIndex((entry) => entry.sent === sent), 1);
  });
  inFlight.push({ sent, reply });
  return reply;
};
