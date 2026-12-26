import type { FailedBy, GivenAnswer, TalkTurn, TalkView, WhyNotBegun } from '@/shared/contract/task-asks';

import { AGENT_EXITED } from '../trouble/acp-trouble';
import { ALLOW_ONCE, CHOSEN } from './ask-of-talk';
import { CANNOT_GO_ON } from './talk-contract';

/** In words the panel's own reading of a trouble knows (`readAcpTrouble`), which also stand under Details. */
const WORDS_OF_FAILURE: Readonly<Record<FailedBy, string>> = {
  'rate-limit': 'Claude Code reported a usage limit.',
  'sign-in': 'Claude Code reported: authentication_failed',
  'not-allowed': 'Claude Code reported that this account may not do this.',
  'account-on-hold': 'Claude Code reported that the account is on hold.',
  billing: 'Claude Code reported a billing problem with the account.',
  request: 'Claude Code reported that its request was not valid.',
  'no-such-model': 'Claude Code reported that the model does not exist or is not open to this account.',
  server: 'Claude Code reported an error of its server.',
  'too-long': 'Claude Code reported that the conversation is too long.',
  'cloud-sign-in': 'Claude Code reported that the sign-in of the cloud account it uses failed.',
  unknown: 'Claude Code reported an error and gave no reason.',
};
export const wordsOfFailure = (by: FailedBy): string => WORDS_OF_FAILURE[by];

/** The error of a conversation that could not open; `readAcpTrouble` knows it by this beginning. */
export const OPEN_FAILED = 'talk-open:';
export const openFailure = (why: string): string => `${OPEN_FAILED}${why}`;

/** The error of a terminal in which no agent came to run. */
export const notBegunFailure = (why: WhyNotBegun): string => openFailure(why === 'did-not-go-on' ? CANNOT_GO_ON : `not-begun-${why}`);

/** `not-begun`: no agent ran, so what it was to be told went to nobody. */
export type TurnBecame = { kind: 'goes-on' } | { kind: 'not-begun'; error: string } | { kind: 'over'; stopReason: 'end_turn' | 'cancelled' | 'not_told' } | { kind: 'failed'; error: string };

/** How the turn that began after `since` stands. `null` for `since`: nothing had been said before it. */
export function turnSince({ turns, stands, notBegun, hears }: Pick<TalkView, 'turns' | 'stands' | 'notBegun' | 'hears'>, since: string | null): TurnBecame {
  if (notBegun !== null) return { kind: 'not-begun', error: notBegunFailure(notBegun) };
  const last = turns.at(-1);
  const own: TalkTurn | null = last && last.id !== since ? last : null;
  const { ended } = own ?? {};
  switch (ended?.kind) {
    case 'whole': return { kind: 'over', stopReason: 'end_turn' };
    case 'stopped': return { kind: 'over', stopReason: 'cancelled' };
    case 'failed': return { kind: 'failed', error: wordsOfFailure(ended.by) };
    case 'not-told': return { kind: 'over', stopReason: 'not_told' };
    // Its terminal shows how it goes on, and nothing else ever will.
    case undefined: return hears === 'no-more' ? { kind: 'over', stopReason: 'not_told' } : stands === 'ended' ? { kind: 'failed', error: AGENT_EXITED } : { kind: 'goes-on' };
  }
}

/** What only the terminal can ask: its first questions, or one whose answer the page cannot give. */
export type NeedsTerminal = 'first' | 'asks' | 'unread' | 'no-more' | null;

export function needsTerminalOf({ hears, stands, asks, notBegun }: Pick<TalkView, 'hears' | 'stands' | 'asks' | 'notBegun'>, isLongUnheard: boolean): NeedsTerminal {
  if (stands === 'ended' || notBegun !== null) return null;
  if (hears === 'unreadable') return 'unread';
  if (hears === 'no-more') return 'no-more';
  if (hears === 'not-yet') return isLongUnheard ? 'first' : null;
  return stands === 'asks-elsewhere' || asks.some(({ answerable }) => answerable === 'elsewhere') ? 'asks' : null;
}

/** What goes to Claude Code for the option that was taken. Only an allow of this very request allows. */
export function answerOf(chosen: string | null, picked: string[][] | null): GivenAnswer {
  if (chosen === ALLOW_ONCE) return { kind: 'allow-once' };
  if (chosen === CHOSEN && picked) return { kind: 'choose', picked };
  return { kind: 'refuse', reason: '' };
}

