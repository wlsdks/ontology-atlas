import { backInBox, withPictureLines } from '@/shared/lib/agent-chat/chat-pictures';
import type { TalkSendInput, TalkSent, TalkView, WhyNotEntered } from '@/shared/contract/task-asks';
import { together } from '@/shared/lib/agent-chat/message-box';

/** `asking`: Atlas has not answered yet. `starts`: an agent was started with it, in `terminal`. `taken`: the conversation itself is about to show it. `not-told`: nobody can tell whether it arrived. */
type OutgoingIs = 'asking' | 'starts' | 'taken' | 'not-told';

export interface Outgoing {
  id: string;
  text: string;
  is: OutgoingIs;
  sentAtMs: number;
  terminal?: string;
}

/** A message that was typed and never entered. It may still stand in the terminal, so it is not back in the box. */
export interface LeftInTerminal {
  id: string;
  text: string;
  why: WhyNotEntered;
  sentAtMs: number;
  /** The conversation has shown it, so its leaving there means that the line is clear. */
  isSeen: boolean;
  /** The line is clear. Whether the person cleared or entered it is not told, so the text may have been sent. */
  isGone: boolean;
}

export type BoxNotice =
  | { is: 'refused'; what: 'send' | 'stop'; code: string }
  /** The text went back into the box, as the program with the line it stood in ended. */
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
  send: (message: TalkSendInput) => Promise<SendBecame>;
  stop: (terminal: string) => Promise<StopBecame>;
  newId: () => string;
  now: () => number;
  /** Says whether the box `key` names has a message that ends with the app: in its terminal, on the way to one, or one that nobody can tell of. */
  hold: (key: string, holds: boolean) => void;
  /** The words of each box that nobody was sent, through the end of the app. */
  unsent: { read: (key: string) => string; keep: (key: string, words: string) => void };
}

const EMPTY: TalkBoxState = { draft: '', outgoing: null, left: null, returned: null, notice: null, isStopping: false };

/** Refusals that tell of the moment, and say nothing once the agent does something else. */
const OF_THE_MOMENT = ['agent-asks', 'menu-stands', 'busy', 'just-typed', 'not-working', 'talk-stop-line-not-found'];
const isOfTheMoment = (notice: BoxNotice | null): boolean => notice?.is === 'refused' && OF_THE_MOMENT.some((why) => notice.code.endsWith(why));

type Heard = Pick<TalkView, 'sending' | 'stands' | 'lines'>;

const squeezed = (text: string): string => text.replace(/\s+/g, '');
/** Whether a line has the message by now: said back by the agent, whoever pressed Enter. */
const isSaid = ({ text, sentAtMs }: { text: string; sentAtMs: number }, lines: Heard['lines']): boolean =>
  lines.some(({ saidAt, body }) => body.kind === 'person' && saidAt !== null && Date.parse(saidAt) >= sentAtMs && squeezed(body.text) === squeezed(text));

/** An agent was started with it and ended, and nobody can tell whether it read it: it stands here alone. */
export const isStartUntold = ({ outgoing }: Pick<TalkBoxState, 'outgoing'>): boolean => outgoing?.is === 'not-told' && outgoing.terminal !== undefined;

/** The state after what the conversation says now. `isFirst`: nothing was heard of it since the box was last shown. */
function heardOf(state: TalkBoxState, { sending, stands, lines }: Heard, { isFirst, terminal }: { isFirst: boolean; terminal: string }, nowMs: number): TalkBoxState {
  let { draft, outgoing, left, returned, notice } = state;
  const sentAt = outgoing?.id === sending?.id ? outgoing?.sentAtMs : undefined;
  // What was sent long ago is a line of the conversation, or a later message took its place.
  if (outgoing && (sending?.id === outgoing.id || (outgoing.is === 'taken' && (isFirst || sending !== null)))) outgoing = null;
  const giveBack = ({ id, text, why }: LeftInTerminal) => {
    // The terminal tells it again to a page that was made anew, whose box has it already.
    const back = backInBox(text);
    if (!draft.startsWith(back)) draft = together(back, draft);
    notice = { is: 'returned', why };
    returned = id;
    left = null;
  };
  if (left && !left.isGone && sending?.id !== left.id && (left.isSeen || isFirst)) left = { ...left, isGone: true };
  if (left?.isGone && isSaid(left, lines)) left = null;
  if ((outgoing?.is === 'not-told' || outgoing?.is === 'starts') && isSaid(outgoing, lines)) outgoing = null;
  // The agent that was started with it left without a word of it. The conversation it was written under ended before.
  if (outgoing?.is === 'starts' && stands === 'ended' && (isFirst || outgoing.terminal === terminal)) {
    draft = together(backInBox(outgoing.text), draft);
    notice = { is: 'returned', why: 'gone' };
    outgoing = null;
  }
  // What another task passed on was not written here, so none of it comes back to this box.
  if (sending?.state.kind === 'not-entered' && sending.state.why !== 'left-to-the-person' && sending.id !== returned) left = { id: sending.id, text: sending.text, why: sending.state.why, sentAtMs: left?.id === sending.id ? left.sentAtMs : (sentAt ?? nowMs), isSeen: true, isGone: false };
  // Entered by hand, so it was sent after all.
  else if (left && left.id === sending?.id) left = null;
  // The line went with the program that drew it.
  if (left && !left.isGone && stands === 'ended') giveBack(left);
  return { ...state, draft, outgoing, left, returned, notice };
}

function afterSending(sent: { id: string; text: string; sentAtMs: number }, became: SendBecame, isLineGone: boolean): Partial<TalkBoxState> {
  switch (became.kind) {
    case 'refused': return { notice: { is: 'refused', what: 'send', code: became.code } };
    case 'typed-only':
    case 'command-entered': return {};
    case 'not-entered': return { left: { ...sent, why: became.why, isSeen: false, isGone: isLineGone } };
    case 'entered':
    case 'known': return { outgoing: isLineGone ? null : { ...sent, is: 'taken' } };
    case 'unknown': return { outgoing: { ...sent, is: 'not-told' } };
    // Nothing was typed, and whoever sent it opens the conversation again.
    case 'needs-new-start': return {};
  }
}

/** The boxes of every conversation, by what each belongs to. Words that were not sent outlive the app, the rest ends with it. */
export function createTalkBoxes({ send, stop, newId, now: clock, hold, unsent }: TalkBoxesParts) {
  let boxes: Readonly<Record<string, TalkBoxState>> = {};
  /** By box, the terminal whose conversation was heard last. */
  const heardIn = new Map<string, string>();
  const listeners = new Set<() => void>();
  /** One state a box that was not touched yet, as its readers compare by identity. */
  const before = new Map<string, TalkBoxState>();
  const read = (key: string): TalkBoxState => {
    const here = boxes[key] ?? before.get(key);
    if (here) return here;
    const draft = unsent.read(key);
    const state = draft === '' ? EMPTY : { ...EMPTY, draft };
    before.set(key, state);
    return state;
  };
  const set = (key: string, change: Partial<TalkBoxState>) => {
    const last = read(key);
    const next = { ...last, ...change };
    boxes = { ...boxes, [key]: next };
    if (next.draft !== last.draft) unsent.keep(key, next.draft);
    hold(key, next.left?.isGone === false || next.outgoing?.is === 'asking' || isStartUntold(next));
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
    /** `null` where nothing was written. `typed-only`: it stands in the terminal, for the person to enter. `command-entered`: what came of it shows there. */
    async send(key: string, terminal: string): Promise<SendBecame['kind'] | null> {
      const { draft, outgoing, left } = read(key);
      const text = withPictureLines(draft);
      if (text.trim() === '') return null;
      if (outgoing?.is === 'asking') {
        set(key, { notice: { is: 'refused', what: 'send', code: 'talk-send-busy' } });
        return 'refused';
      }
      const id = newId();
      const sentAtMs = clock();
      set(key, { draft: '', notice: null, outgoing: { id, text, is: 'asking', sentAtMs }, left: left?.isGone ? null : left });
      const answered = await send({ terminal, id, text, limit: 'follows' });
      // This box opens nothing, so the words come back to it.
      const became: SendBecame = answered.kind === 'needs-new-start' ? { kind: 'refused', code: answered.kind } : answered;
      const now = read(key);
      // The task has another terminal by now, whose conversation tells nothing of this one.
      const isLineGone = heardIn.has(key) && heardIn.get(key) !== terminal;
      // The conversation showed it meanwhile, and tells the rest.
      if (now.outgoing?.id !== id) return became.kind;
      set(key, { outgoing: null, ...(became.kind === 'refused' ? { draft: together(backInBox(text), now.draft) } : {}), ...afterSending({ id, text, sentAtMs }, became, isLineGone) });
      return became.kind;
    },
    /** Starts an agent with the words of the box, or with none. They are back in it where `start` opens no terminal. */
    async start(key: string, start: (text: string) => Promise<string | null>): Promise<void> {
      const { draft, outgoing, left } = read(key);
      const text = withPictureLines(draft);
      if (outgoing?.is === 'asking') return;
      const sent = { id: newId(), text, sentAtMs: clock() };
      const isSilent = text.trim() === '';
      if (!isSilent) set(key, { draft: '', notice: null, outgoing: { ...sent, is: 'asking' }, left: left?.isGone ? null : left });
      const terminal = await start(isSilent ? '' : text);
      if (isSilent || read(key).outgoing?.id !== sent.id) return;
      set(key, terminal === null ? { outgoing: null, draft: together(backInBox(text), read(key).draft) } : { outgoing: { ...sent, is: 'starts', terminal } });
    },
    /** Starts an agent with a message of another box. Until the conversation tells of it the message stands here, and comes back here where the agent leaves without it. */
    async startWith(key: string, text: string, start: (text: string) => Promise<string | null>): Promise<string | null> {
      const { outgoing, left } = read(key);
      if (outgoing?.is === 'asking') return null;
      const sent = { id: newId(), text, sentAtMs: clock() };
      set(key, { notice: null, outgoing: { ...sent, is: 'asking' }, left: left?.isGone ? null : left });
      const terminal = await start(text);
      if (read(key).outgoing?.id === sent.id) set(key, { outgoing: terminal === null ? null : { ...sent, is: 'starts', terminal } });
      return terminal;
    },
    /** Sends a message of another box, which keeps its own words: one that is refused stays with whoever wrote it. */
    async post(key: string, message: TalkSendInput): Promise<SendBecame> {
      const { id, text } = message;
      const { outgoing, left } = read(key);
      if (outgoing?.is === 'asking') {
        const code = 'talk-send-busy';
        set(key, { notice: { is: 'refused', what: 'send', code } });
        return { kind: 'refused', code };
      }
      const sentAtMs = clock();
      set(key, { notice: null, outgoing: { id, text, is: 'asking', sentAtMs }, left: left?.isGone ? null : left });
      const became = await send(message);
      // One that an agent was started with is not answered by another that was refused.
      const before = became.kind === 'refused' && outgoing?.is === 'starts' ? outgoing : null;
      if (read(key).outgoing?.id === id) set(key, { outgoing: before, ...afterSending({ id, text, sentAtMs }, became, false) });
      return became;
    },
    /** The agent in `terminal` ended. `unheard`: its conversation has no word of what it was started with. `untold`: that conversation cannot be read, so it may have. */
    ended(key: string, terminal: string, words: 'unheard' | 'untold') {
      const { draft, outgoing } = read(key);
      if (outgoing?.is !== 'starts' || outgoing.terminal !== terminal) return;
      if (words === 'untold') set(key, { outgoing: { ...outgoing, is: 'not-told' } });
      else set(key, { draft: together(backInBox(outgoing.text), draft), outgoing: null, notice: { is: 'returned', why: 'gone' } });
    },
    /** Hands over what came back, for a box that is drawn elsewhere. */
    takeWords(key: string): string {
      const { draft } = read(key);
      if (draft !== '') set(key, { draft: '' });
      return draft;
    },
    async stop(key: string, terminal: string): Promise<StopBecame> {
      if (read(key).isStopping) return { kind: 'unknown' };
      set(key, { isStopping: true, notice: null });
      const became = await stop(terminal);
      set(key, { isStopping: false, notice: became.kind === 'done' ? read(key).notice : became.kind === 'refused' ? { is: 'refused', what: 'stop', code: became.code } : { is: 'stop-not-told' } });
      return became;
    },
    /** Follows the conversation the box writes to, in `terminal`, until what it returns is called. */
    follow(key: string, terminal: string, talk: { subscribe: (listener: () => void) => () => void; read: () => { talk: Heard | null } }) {
      // What the last terminal's agent refused says nothing of the one that runs now.
      if (heardIn.has(key) && heardIn.get(key) !== terminal && read(key).notice?.is === 'refused') set(key, { notice: null });
      heardIn.set(key, terminal);
      let before: Heard | null = null;
      const hear = () => {
        const now = talk.read().talk;
        if (!now || (before && now.sending === before.sending && now.stands === before.stands && now.lines === before.lines)) return;
        const state = read(key);
        const next = heardOf(state, now, { isFirst: before === null, terminal }, clock());
        if (before && now.stands !== before.stands && (isOfTheMoment(next.notice) || (before.stands === 'ended' && next.notice?.is === 'refused'))) next.notice = null;
        before = now;
        if ((Object.keys(next) as (keyof TalkBoxState)[]).some((part) => next[part] !== state[part])) set(key, next);
      };
      hear();
      return talk.subscribe(hear);
    },
    /** What the box belonged to is gone for good. */
    forget(key: string) {
      heardIn.delete(key);
      if (read(key) === EMPTY) return;
      set(key, EMPTY);
      before.delete(key);
      boxes = Object.fromEntries(Object.entries(boxes).filter(([each]) => each !== key));
    },
  };
}
