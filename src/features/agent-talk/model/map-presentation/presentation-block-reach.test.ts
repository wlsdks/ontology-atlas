import { describe, expect, it } from 'vitest';

import ko from '../../../../../messages/ko.json';
import en from '../../../../../messages/en.json';
import { buildTalkPresentationTrace } from './presentation-trace';
import type { TalkEvent } from '../conversation/talk-events';

/**
 * The blocked card may name only reasons the panel can reach: `intent_inactive` and
 * `turn_incomplete` are re-checked before the card draws. If a guard relaxes, `t()` would
 * print a raw key; these cases fail first.
 */

const user = (text: string): TalkEvent => ({ kind: 'user', id: 'u', text });
const agent = (text: string): TalkEvent => ({ kind: 'agent', id: 'a', text });

/** The three things the panel checks before it draws the card. */
const REQUEST = 'Walk me through the business flow.';
const underPanelGuards = (events: readonly TalkEvent[]) =>
  buildTalkPresentationTrace({
    intent: { kind: 'business-flow' } as never,
    expectedUserText: REQUEST,
    sessionStatus: 'ready',
    events,
    knownSlugs: new Set<string>(),
    knownRelations: new Set<string>(),
  });

type Reason = Extract<ReturnType<typeof buildTalkPresentationTrace>, { status: 'blocked' }>['reason'];
/** Every reason but the two the panel rules out; the compiler refuses a list that misses one. */
const REACHABLE: Record<Exclude<Reason, 'intent_inactive' | 'turn_incomplete'>, true> = {
  no_answer: true,
  source_hidden_unproven: true,
  no_full_body_reads: true,
  full_body_read_budget_exceeded: true,
  scene_count_out_of_range: true,
  scene_uncited: true,
  citation_not_read: true,
  relation_not_in_graph: true,
};

describe('the presentation block card names only reachable reasons', () => {
  it('never answers with a reason the panel has already ruled out', () => {
    const result = underPanelGuards([user(REQUEST), agent('An answer that exists.')]);
    expect(['intent_inactive', 'turn_incomplete']).not.toContain(
      result.status === 'blocked' ? result.reason : '',
    );
  });

  it('carries a sentence for every reason it can still give and for no other, in both catalogues', () => {
    // `no_answer` stays: the panel looks for an answer anywhere in the conversation, the builder
    // for one inside this turn, so a turn that answered nothing still reaches it.
    const noAnswer = underPanelGuards([agent('An older turn answered.'), user(REQUEST)]);
    expect(noAnswer).toMatchObject({ status: 'blocked', reason: 'no_answer' });

    for (const catalogue of [ko, en]) {
      expect(Object.keys(catalogue.agentTalk.presentation.blockReason).sort()).toEqual(Object.keys(REACHABLE).sort());
    }
  });
});
