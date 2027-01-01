import type { Hears } from '@/shared/contract/task-asks';

import type { TaskTalkState } from '@/shared/lib/agent-chat/talk/task-talk';

export type TalkPlace = 'talk' | 'terminal';

/**
 * What the middle of a task can show. `waits`: not told yet. `first`: Claude Code asks its first question, which only
 * its terminal shows. `off`: it runs, and its conversation is not heard. `none`: there is nothing to say of one.
 */
export type TalkOffer = 'waits' | 'both' | 'first' | 'off' | 'none';

/** `null`: not told yet. `wordless`: it is over and holds no word, so only its terminal can say why; its end alone counts as heard. */
export type Hearing = Hears | 'unread' | 'wordless' | null;

export function hearingOf({ talk, isUnread }: Pick<TaskTalkState, 'talk' | 'isUnread'>): Hearing {
  if (isUnread) return 'unread';
  if (talk === null) return null;
  return talk.hears === 'yes' && talk.stands === 'ended' && talk.lines.length === 0 && talk.earlier === 0 ? 'wordless' : talk.hears;
}

/** What a conversation tells of the words its agent was started with and ended after; `null` while it may still tell. */
export function wordsOfEnded(hears: Hearing): 'by-its-lines' | 'unheard' | 'untold' | null {
  switch (hears) {
    case null: return null;
    case 'yes': return 'by-its-lines';
    case 'not-yet': case 'at-its-line': case 'wordless': return 'unheard';
    case 'unread': case 'nothing': case 'unreadable': case 'no-more': return 'untold';
  }
}

export function talkOffer(hears: Hearing, { isRunning, isListed }: { isRunning: boolean; isListed: boolean }): TalkOffer {
  switch (hears) {
    case null: return isListed ? 'waits' : 'none';
    case 'yes': return 'both';
    case 'unread': case 'wordless': return 'none';
    case 'nothing': case 'unreadable': case 'no-more': return 'off';
    // Claude Code lists a session only once its first question is answered.
    case 'not-yet': case 'at-its-line': return !isRunning ? 'none' : isListed ? 'off' : 'first';
  }
}

/** By terminal, for as long as it can be open: a restart of Atlas ends them all. */
export function createPlaceChoice() {
  let chosen: ReadonlyMap<string, TalkPlace> = new Map();
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** `null` until somebody chose. */
    of: (terminal: string | null): TalkPlace | null => (terminal === null ? null : (chosen.get(terminal) ?? null)),
    choose(terminal: string, place: TalkPlace) {
      chosen = new Map(chosen).set(terminal, place);
      listeners.forEach((listener) => listener());
    },
  };
}
