import { useEffect, useRef } from 'react';

import type { ChatWaitAnswer } from '@/shared/lib/agent-chat/chat-wait-answer';
import type { AppAddress } from '@/shared/lib/navigation/app-address';

/** What an open request would do, in the five kinds a row words it by; `target` is what it names. */
export interface ChatWaitAsk {
  action: 'execute' | 'edit' | 'delete' | 'read' | 'other';
  target: string | null;
  /** `file` when `target` is a path or a concept; `title` when it is only the agent's words for the request. */
  targetIs?: 'file' | 'title';
  /** The folder the agent says a command runs in; absent or `null` when it does not say. */
  cwd?: string | null;
  /** What the card holds, for a card whose turn has already ended; `target` then names every file known. */
  card?: ChatWaitCard;
}

export interface ChatWaitCard {
  changes: number;
  files: readonly string[];
  /** Every change names its files. */
  isWhole: boolean;
}

/**
 * The permission requests a mounted conversation panel holds open. A conversation's session lives
 * inside its screen, so the panel publishes each open request here and the app reads it from one
 * place. The attention watcher reads only what a notification may name, the agent and the folder's
 * name; the rest stays in this window for the app's own list of what waits: the folder, what the
 * request would do, the person's request that started the turn, and the screen that holds the card.
 * A panel that names none of these leaves them out.
 */
export interface ChatWait {
  agent: string | null;
  folderName: string | null;
  since: number;
  folderRoot?: string | null;
  ask?: ChatWaitAsk | null;
  request?: string | null;
  door?: AppAddress | null;
  /** The workarounds fix whose conversation asks: its door's screen shows it only once it is seated there. */
  fixId?: string | null;
  /** What another screen may answer of it in place; absent or `null` where it may answer nothing. */
  answer?: ChatWaitAnswer | null;
  /** The pid of the Atlas agent program that asks, which Work status lists it under. */
  agentPid?: number | null;
}

/** The only answers another screen may send: never `allow_always`, never a mode change. */
export type ChatWaitChoice = 'allow_once' | 'reject_once';
/**
 * `sent`: the request's own answer went once. `answeredThere`: the request is no longer open here,
 * or an earlier press already answered it. `failed`: the answer did not go, and the request stays.
 */
export type ChatWaitResponse = 'sent' | 'answeredThere' | 'failed';
/** Returns `answeredThere` when the request was answered in its own conversation first; throws when the answer did not go. */
export type ChatWaitResponder = (choice: ChatWaitChoice) => void | 'answeredThere';

const CHOICES: ReadonlySet<string> = new Set<ChatWaitChoice>(['allow_once', 'reject_once']);

const NO_WAITS: ReadonlyMap<string, ChatWait> = new Map();
let waits: ReadonlyMap<string, ChatWait> = NO_WAITS;
const listeners = new Set<() => void>();
/** By key: who answers the open request. Not part of what is read, so a change tells no one. */
const responders = new Map<string, ChatWaitResponder>();

function publish(next: ReadonlyMap<string, ChatWait>) {
  waits = next;
  listeners.forEach((listener) => listener());
}

export const chatWaits = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  read: () => waits,
  readServer: () => NO_WAITS,
  /** `key` names one request: its conversation's session and the request's own id. */
  open(key: string, wait: ChatWait) {
    const next = new Map(waits);
    next.set(key, wait);
    publish(next);
  },
  /**
   * Opens a request, or rewrites what it names in place; its age stays from when it first opened,
   * and a wait that names the same things again changes nothing and tells no one.
   */
  hold(key: string, wait: Omit<ChatWait, 'since'>, now = Date.now()) {
    const held = waits.get(key);
    const next: ChatWait = { ...wait, since: held?.since ?? now };
    if (held && JSON.stringify(held) === JSON.stringify(next)) return;
    chatWaits.open(key, next);
  },
  /**
   * Who answers the request open under `key`, until the wait closes. The returned drop removes it
   * only while it is still the one held, so a later responder under the same key stays.
   */
  answerBy(key: string, responder: ChatWaitResponder): () => void {
    responders.set(key, responder);
    return () => {
      if (responders.get(key) === responder) responders.delete(key);
    };
  },
  /**
   * Answers an open request once. The responder is removed before it is called, so a second press
   * finds none; if it throws, it is put back and the request keeps both answers.
   */
  respond(key: string, choice: ChatWaitChoice): ChatWaitResponse {
    if (!waits.has(key)) return 'answeredThere';
    if (!CHOICES.has(choice)) return 'failed';
    const responder = responders.get(key);
    if (!responder) return 'answeredThere';
    responders.delete(key);
    try {
      return responder(choice) === 'answeredThere' ? 'answeredThere' : 'sent';
    } catch {
      if (waits.has(key) && !responders.has(key)) responders.set(key, responder);
      return 'failed';
    }
  },
  close(key: string) {
    responders.delete(key);
    if (!waits.has(key)) return;
    const next = new Map(waits);
    next.delete(key);
    publish(next);
  },
  reset() {
    responders.clear();
    publish(NO_WAITS);
  },
};

export type PublishedChatWait = Omit<ChatWait, 'since'> & { key: string };

/**
 * Holds the request open while it is given and the panel is mounted. `responder` answers it from
 * another screen: it is held once per key and calls the latest render's responder, so a press
 * reaches the request open now; it goes when the wait is withdrawn or its key changes, and after
 * one answer it stays gone for that key.
 */
export function usePublishChatWait(wait: PublishedChatWait | null, responder?: ChatWaitResponder): void {
  const key = wait?.key ?? null;
  const latest = useRef(responder);
  const answers = responder !== undefined;
  useEffect(() => {
    latest.current = responder;
  });
  useEffect(() => {
    if (key === null) return;
    return () => chatWaits.close(key);
  }, [key]);
  useEffect(() => {
    if (key === null || !answers) return;
    return chatWaits.answerBy(key, (choice) => {
      const current = latest.current;
      if (!current) throw new Error('This request has no answer here.');
      return current(choice);
    });
  }, [key, answers]);
  // Every render: a door is written afresh each time, and `hold` keeps a wait that did not change.
  useEffect(() => {
    if (wait === null) return;
    const { key: held, ...named } = wait;
    chatWaits.hold(held, named);
  });
}
