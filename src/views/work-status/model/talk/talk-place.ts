import type { Hears } from '@/shared/contract/task-asks';

export type TalkPlace = 'talk' | 'terminal';

/**
 * What the middle of a task can show. `waits`: not told yet. `first`: Claude Code asks its first question, which only
 * its terminal shows. `off`: it runs, and its conversation is not heard. `none`: there is nothing to say of one.
 */
export type TalkOffer = 'waits' | 'both' | 'first' | 'off' | 'none';

export function talkOffer(hears: Hears | 'unread' | null, { isRunning, isListed }: { isRunning: boolean; isListed: boolean }): TalkOffer {
  switch (hears) {
    case null: return isListed ? 'waits' : 'none';
    case 'yes': return 'both';
    case 'unread': return 'none';
    case 'unreadable': return 'off';
    // Claude Code lists a session only once its first question is answered.
    case 'not-yet': return !isRunning ? 'none' : isListed ? 'off' : 'first';
  }
}

/** By terminal, for as long as it can be open: a restart of Atlas ends them all. */
export function createPlaceChoice() {
  let atTerminal: ReadonlySet<string> = new Set();
  const listeners = new Set<() => void>();
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    of: (terminal: string | null): TalkPlace => (terminal !== null && atTerminal.has(terminal) ? 'terminal' : 'talk'),
    choose(terminal: string, place: TalkPlace) {
      atTerminal = new Set([...atTerminal].filter((each) => each !== terminal).concat(place === 'terminal' ? [terminal] : []));
      listeners.forEach((listener) => listener());
    },
  };
}
