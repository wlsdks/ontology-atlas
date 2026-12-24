import { invoke } from '@tauri-apps/api/core';

import { replyOf, type ActName, type Failed, type Operations, type Reply, type Sent, type SharedCode } from './call';

/** What an act's domain or the door refuses a target with. */
type ActCode<Name extends ActName> = Operations[Name]['code'] | SharedCode;

/** How the change of one target ended (`act-door/src/door/changes.rs`). */
export type Ended<Name extends ActName> = (
  | { kind: 'done'; did: Operations[Name]['did'] }
  | { kind: 'not-done'; failure: Failed<ActCode<Name>> }
  | { kind: 'unknown' }
) & { isUnrecorded?: true };

/** What the offer of an act answers. */
export interface Offer<Name extends ActName> { act: Name; id: string; shown: Operations[Name]['shown'] }

/** What the page sends under the name of an act. */
export type ActAsk<Name extends ActName> = { ask: 'offer'; input: Operations[Name]['input'] } | { ask: 'press'; id: string };

/**
 * Offers and presses an act whose button says all there is to say, so the person is shown nothing in
 * between. It answers once the last target ended; a target that was left alone fails nothing else.
 */
export async function pressAtOnce<Name extends ActName>(name: Name, input: Sent<Operations[Name]['input']>): Promise<Reply<Ended<Name>[], ActCode<Name>>> {
  const offer = await replyOf<Offer<Name>, Operations[Name]['code']>(invoke(name, { ask: 'offer', input }));
  if (offer.kind === 'failed') return offer;
  return replyOf<Ended<Name>[], Operations[Name]['code']>(invoke(name, { ask: 'press', id: offer.value.id }));
}
