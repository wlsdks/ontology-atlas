import { codedFailure, failureCodeOf } from '@/shared/lib/failures/failure-code';

import type { RequestKind } from '../open-vault-protocol';
import { nextRequestNumber } from '../request-number';
import { decodeHexLayoutReply, writeHexSettings, type HexLayoutReply, type HexLayoutSettings } from './hex-layout-wire';
import { sendAboutMap, type MapAnswered } from './map-model-client';
import { HEX_VIEW, NEURAL_VIEW, numberRequest, sameBytes, writeMapRequest, type ViewPart } from './map-wire';
import { decodeNeuralLayoutReply, writeNeuralSettings, type NeuralLayoutReply } from './neural-layout-wire';

/** The code of a request a newer one of its view outdated: the newer one answers instead, so nothing is shown. */
export const OUTDATED_LAYOUT = 'outdated';

interface Asked<Reply> {
  picture: object;
  part: ViewPart;
  reply: Promise<Reply>;
}

/**
 * One view's layouts, asked of Rust through `open_vault_layout`. The newest asking is kept with its
 * reply, in flight or answered, so a switch's prediction and the view it opens share one layout; a
 * failed one is forgotten. Two askings are the same when the folder says the same of the same
 * concepts and their parts are equal, whichever revision each was asked at. A request a newer one
 * outdated rejects with `outdated`, the newest one at Rust's deadline with `cancelled`, a reply that
 * cannot be read with `layout-malformed`, and outside the app with `no-runtime`.
 */
function layoutsOf<Settings, Reply extends { requestNumber: number }>(
  kind: RequestKind,
  view: number,
  write: (conceptPlaces: ReadonlyMap<string, number>, settings: Settings) => ViewPart,
  decode: (bytes: Uint8Array, ids: readonly string[]) => Reply,
): (about: MapAnswered, settings: Settings) => Promise<Reply> {
  let newest: Asked<Reply> | null = null;

  const send = async ({ graph }: MapAnswered, part: ViewPart, isNewest: () => boolean): Promise<Reply> => {
    let number = 0;
    let bytes: Uint8Array;
    try {
      bytes = await sendAboutMap(graph, (held) => {
        if (number > 0 && !isNewest()) throw codedFailure(OUTDATED_LAYOUT);
        const request = writeMapRequest(view, graph, held, null, part);
        number = nextRequestNumber(kind);
        numberRequest(request, number);
        return request;
      });
    } catch (error) {
      if (!isNewest() && failureCodeOf(error) === 'cancelled') throw codedFailure(OUTDATED_LAYOUT);
      throw error;
    }
    if (!isNewest()) throw codedFailure(OUTDATED_LAYOUT);
    let reply: Reply;
    try {
      reply = decode(bytes, [...graph.nodes.map((node) => node.id), ...part.beside]);
    } catch {
      throw codedFailure('layout-malformed', 'the reply is not a layout reply');
    }
    if (reply.requestNumber !== number) throw codedFailure('layout-malformed', 'the reply answers another request');
    return reply;
  };

  return (about, settings) => {
    const part = write(about.places, settings);
    const { picture } = about;
    if (newest?.picture === picture && sameBytes(newest.part.bytes, part.bytes) && newest.part.beside.join('\0') === part.beside.join('\0')) return newest.reply;

    const asked: Asked<Reply> = { picture, part, reply: send(about, part, () => newest === asked) };
    newest = asked;
    asked.reply.catch(() => {
      if (newest === asked) newest = null;
    });
    return asked.reply;
  };
}

/** The hex board of a graph Rust has answered a model of. O(the settings) to write and compare. */
export const askHexLayout: (about: MapAnswered, settings: HexLayoutSettings) => Promise<HexLayoutReply> =
  layoutsOf('hex-layout', HEX_VIEW, writeHexSettings, decodeHexLayoutReply);

/** Neural's cloud of a graph; it has no settings. O(concepts) to write, as any request is. */
export const askNeuralLayout: (about: MapAnswered, settings: null) => Promise<NeuralLayoutReply> =
  layoutsOf('neural-layout', NEURAL_VIEW, writeNeuralSettings, decodeNeuralLayoutReply);
