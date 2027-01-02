import type { FailedBy, FirstQuestion, TalkTurn, TalkView, WhyNotBegun } from '@/shared/contract/task-asks';

import { AGENT_EXITED, FOLDER_LEFT, NOT_BEGUN, OPEN_FAILED } from '../trouble/talk-trouble';
import { CANNOT_GO_ON } from './talk-contract';

/** In words the panel's own reading of a trouble knows (`readTalkTrouble`), which also stand under Details. */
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
  'folder-left-the-list': FOLDER_LEFT,
  unknown: 'Claude Code reported an error and gave no reason.',
};
export const wordsOfFailure = (by: FailedBy): string => WORDS_OF_FAILURE[by];

export const openFailure = (why: string): string => `${OPEN_FAILED}${why}`;

/** The error of a terminal in which no agent came to run. */
export const notBegunFailure = (why: WhyNotBegun): string => openFailure(why === 'did-not-go-on' ? CANNOT_GO_ON : `${NOT_BEGUN}${why}`);

/** `not-begun`: no agent ran, so what it was to be told went to nobody. `command`: it was a command, which need begin no turn. */
export type TurnBecame = { kind: 'goes-on' } | { kind: 'not-begun'; error: string } | { kind: 'over'; stopReason: 'end_turn' | 'cancelled' | 'not_told' | 'command' } | { kind: 'failed'; error: string };

const AT_WORK: ReadonlySet<TalkView['stands']> = new Set(['works', 'asks', 'asks-elsewhere']);

/** How `turn` stands. `null`: it has not begun; `not-held`: later turns took its place, and nothing tells how it ended. */
export function turnBecame({ stands, notBegun, hears, turns }: Pick<TalkView, 'stands' | 'notBegun' | 'hears' | 'turns'>, turn: TalkTurn | 'not-held' | null): TurnBecame {
  if (notBegun !== null) return { kind: 'not-begun', error: notBegunFailure(notBegun) };
  if (turn === 'not-held') return { kind: 'over', stopReason: 'not_told' };
  const { ended } = turn ?? {};
  switch (ended?.kind) {
    case 'whole': return { kind: 'over', stopReason: 'end_turn' };
    case 'stopped': return { kind: 'over', stopReason: 'cancelled' };
    case 'failed': return { kind: 'failed', error: wordsOfFailure(ended.by) };
    case 'not-told':
      if (stands === 'ended') return { kind: 'failed', error: AGENT_EXITED };
      // What became of the agent is told right after the end of its turn.
      return AT_WORK.has(stands) && turns.at(-1)?.id === turn?.id ? { kind: 'goes-on' } : { kind: 'over', stopReason: 'not_told' };
    // Its terminal shows how it goes on, and nothing else ever will.
    case undefined: return hears === 'no-more' || hears === 'nothing' ? { kind: 'over', stopReason: 'not_told' } : stands === 'ended' ? { kind: 'failed', error: AGENT_EXITED } : { kind: 'goes-on' };
  }
}

/**
 * What only the terminal can do: a question before the conversation begins, a later one whose answer the page cannot give, or a
 * message that waits for Enter there. `unheard`: nothing is heard and no question is known, so the terminal shows what goes on.
 */
export type NeedsTerminal = FirstQuestion | 'unheard' | 'asks' | 'unread' | 'untold' | 'no-more' | 'typed' | null;

const FIRST_QUESTIONS: Readonly<Record<FirstQuestion, true>> = { 'trusts-the-folder': true, 'lets-hooks-run': true, another: true };
export const isFirstQuestion = (needs: NeedsTerminal): needs is FirstQuestion => needs !== null && Object.hasOwn(FIRST_QUESTIONS, needs);

export function needsTerminalOf({ hears, stands, asks, asksFirst, notBegun }: Pick<TalkView, 'hears' | 'stands' | 'asks' | 'asksFirst' | 'notBegun'>, isLongUnheard: boolean): NeedsTerminal {
  if (stands === 'ended' || notBegun !== null) return null;
  if (hears === 'unreadable') return 'unread';
  if (hears === 'nothing') return 'untold';
  if (hears === 'no-more') return 'no-more';
  if (hears === 'not-yet') return asksFirst ?? (isLongUnheard ? 'unheard' : null);
  if (hears === 'at-its-line') return isLongUnheard ? 'unheard' : null;
  return stands === 'asks-elsewhere' || asks.some(({ answerable }) => answerable === 'elsewhere') ? 'asks' : null;
}
