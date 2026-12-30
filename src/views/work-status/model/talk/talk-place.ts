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

/** Each task opens on its terminal. By terminal, for as long as it can be open: a restart of Atlas ends them all. */
export function createPlaceChoice() {
  let atTalk: ReadonlySet<string> = new Set();
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    of: (terminal: string | null): TalkPlace => (terminal !== null && atTalk.has(terminal) ? 'talk' : 'terminal'),
    choose(terminal: string, place: TalkPlace) {
      atTalk = new Set([...atTalk].filter((each) => each !== terminal).concat(place === 'talk' ? [terminal] : []));
      listeners.forEach((listener) => listener());
    },
  };
}
