import type { TalkSent, TalkView, WhyNotEntered } from '@/shared/contract/task-asks';
import { together } from '@/shared/lib/agent-chat/message-box';

/** `asking`: Atlas has not answered yet. `taken`: the conversation itself is about to show it. `not-told`: nobody can tell whether it arrived. */
type OutgoingIs = 'asking' | 'taken' | 'not-told';

export interface Outgoing {
  id: string;
  text: string;
  is: OutgoingIs;
}

/** A message that was typed and never entered. It may still stand in the terminal, so it is not back in the box. */
export interface LeftInTerminal {
  id: string;
  text: string;
  why: WhyNotEntered;
  /** The conversation has shown it, so its leaving there means that the line is clear. */
  isSeen: boolean;
}

export type BoxNotice =
  | { is: 'refused'; what: 'send' | 'stop'; code: string }
  /** The text went back into the box after it left the terminal. */
  | { is: 'returned'; why: WhyNotEntered }
  | { is: 'stop-not-told' };

export interface TalkBoxState {
  draft: string;
  /** Pressed Send, and not yet in the conversation. */
  outgoing: Outgoing | null;
  left: LeftInTerminal | null;
  /** The last message whose text went back. An ended conversation goes on showing it. */
  returned: string | null;
  notice: BoxNotice | null;
  isStopping: boolean;
}

export type SendBecame = TalkSent | { kind: 'refused'; code: string } | { kind: 'unknown' };
export type StopBecame = { kind: 'done' } | { kind: 'refused'; code: string } | { kind: 'unknown' };

export interface TalkBoxesParts {
  send: (message: { terminal: string; id: string; text: string }) => Promise<SendBecame>;
  stop: (terminal: string) => Promise<StopBecame>;
  newId: () => string;
  /** Says whether the box `key` names holds words that end with the app. */
  hold: (key: string, holds: boolean) => void;
}

const EMPTY: TalkBoxState = { draft: '', outgoing: null, left: null, returned: null, notice: null, isStopping: false };

/** Refusals that tell of the moment, and say nothing once the agent does something else. */
const OF_THE_MOMENT = ['agent-asks', 'menu-stands', 'busy', 'just-typed', 'not-working', 'talk-stop-line-not-found'];
const isOfTheMoment = (notice: BoxNotice | null): boolean => notice?.is === 'refused' && OF_THE_MOMENT.some((why) => notice.code.endsWith(why));

type Heard = Pick<TalkView, 'sending' | 'stands'>;

/** The state after what the conversation says now. `isFirst`: nothing was heard of it since the box was last shown. */
function heardOf(state: TalkBoxState, { sending, stands }: Heard, isFirst: boolean): TalkBoxState {
  let { draft, outgoing, left, returned, notice } = state;
  // What was sent long ago is a line of the conversation, or a later message took its place.
  if (outgoing && (sending?.id === outgoing.id || (outgoing.is === 'taken' && (isFirst || sending !== null)))) outgoing = null;
  const giveBack = ({ id, text, why }: LeftInTerminal) => {
    draft = together(text, draft);
    notice = { is: 'returned', why };
    returned = id;
    left = null;
  };
  if (left && sending?.id !== left.id && (left.isSeen || isFirst)) giveBack(left);
  if (sending?.state.kind === 'not-entered' && sending.id !== returned) left = { id: sending.id, text: sending.text, why: sending.state.why, isSeen: true };
  // Entered by hand, so it was sent after all.
  else if (left && left.id === sending?.id) left = null;
  // The line went with the program that drew it.
  if (left && stands === 'ended') giveBack(left);
  return { ...state, draft, outgoing, left, returned, notice };
}

/** The boxes of every conversation, by what each belongs to. They hold what is not sent for as long as the app runs, and nothing on the disk. */
export function createTalkBoxes({ send, stop, newId, hold }: TalkBoxesParts) {
  let boxes: Readonly<Record<string, TalkBoxState>> = {};
  const listeners = new Set<() => void>();
  const read = (key: string): TalkBoxState => boxes[key] ?? EMPTY;
  const set = (key: string, change: Partial<TalkBoxState>) => {
    const next = { ...read(key), ...change };
    boxes = { ...boxes, [key]: next };
    hold(key, next.draft.trim() !== '' || next.left !== null);
    listeners.forEach((listener) => listener());
  };

  return {
    read,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    write: (key: string, draft: string) => set(key, { draft, notice: null }),
    /** The person looked in the terminal, where what was said may have changed. */
    looked(key: string) {
      if (read(key).notice) set(key, { notice: null });
    },
    /** `null` where nothing was written. `typed-only`: it stands in the terminal, for the person to enter. */
    async send(key: string, terminal: string): Promise<SendBecame['kind'] | null> {
      const { draft: text, outgoing } = read(key);
      if (text.trim() === '') return null;
      if (outgoing?.is === 'asking') {
        set(key, { notice: { is: 'refused', what: 'send', code: 'talk-send-busy' } });
        return 'refused';
      }
      const id = newId();
      set(key, { draft: '', notice: null, outgoing: { id, text, is: 'asking' } });
      const became = await send({ terminal, id, text });
      const now = read(key);
      // The conversation showed it meanwhile, and tells the rest.
      if (now.outgoing?.id !== id) return became.kind;
      switch (became.kind) {
        case 'refused': set(key, { outgoing: null, draft: together(text, now.draft), notice: { is: 'refused', what: 'send', code: became.code } }); break;
        case 'typed-only': set(key, { outgoing: null }); break;
        case 'not-entered': set(key, { outgoing: null, left: { id, text, why: became.why, isSeen: false } }); break;
        case 'entered':
        case 'known': set(key, { outgoing: { id, text, is: 'taken' } }); break;
        case 'unknown': set(key, { outgoing: { id, text, is: 'not-told' } }); break;
      }
      return became.kind;
    },
    async stop(key: string, terminal: string) {
      if (read(key).isStopping) return;
      set(key, { isStopping: true, notice: null });
      const became = await stop(terminal);
      set(key, { isStopping: false, notice: became.kind === 'done' ? read(key).notice : became.kind === 'refused' ? { is: 'refused', what: 'stop', code: became.code } : { is: 'stop-not-told' } });
    },
    /** Follows the conversation the box writes to, until what it returns is called. */
    follow(key: string, talk: { subscribe: (listener: () => void) => () => void; read: () => { talk: Heard | null } }) {
      let before: Heard | null = null;
      const hear = () => {
        const now = talk.read().talk;
        if (!now || (before && now.sending === before.sending && now.stands === before.stands)) return;
        const state = read(key);
        const next = heardOf(state, now, before === null);
        if (before && now.stands !== before.stands && isOfTheMoment(next.notice)) next.notice = null;
        before = now;
        if ((Object.keys(next) as (keyof TalkBoxState)[]).some((part) => next[part] !== state[part])) set(key, next);
      };
      hear();
      return talk.subscribe(hear);
    },
    /** What the box belonged to is gone for good. */
    forget(key: string) {
      if (!(key in boxes)) return;
      set(key, EMPTY);
      boxes = Object.fromEntries(Object.entries(boxes).filter(([each]) => each !== key));
    },
  };
}
