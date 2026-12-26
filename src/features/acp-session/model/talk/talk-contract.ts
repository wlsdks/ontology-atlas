import type { Acts } from '@/shared/lib/atlas-client/call';
import type { GivenAnswer, KeptDetail, SaidToAnswer, TalkChange, TalkMode, TalkRun, TalkSent, TalkView } from '@/shared/contract/task-asks';

/** What a panel opens a conversation with. */
export interface TalkOpening {
  /** The page's own, a UUID: the same one opens once. */
  id: string;
  folder: string;
  /** `opened` is the id of the last opening of the conversation that goes on. */
  conversation: { kind: 'new' } | { kind: 'goes-on'; opened: string };
  message: string;
  instructions: string;
  /** As every panel lists them for its agent: Atlas's own by its name, and the connectors. */
  servers: readonly unknown[];
  mode: TalkMode;
  run: TalkRun;
}

export const CANNOT_GO_ON = 'talk-open-cannot-go-on';
export type OpenRefusal = Acts['talk_open']['code'] | typeof CANNOT_GO_ON;

export type TalkOpened =
  | { kind: 'opened'; terminal: string }
  | { kind: 'refused'; why: OpenRefusal | (string & {}) }
  | { kind: 'unknown' };

/** `gone`: it no longer waited, so nothing was sent. `unknown`: nobody can tell. */
export type AnswerBecame = 'done' | 'gone' | 'failed' | 'unknown';
export type SendBecame = TalkSent | { kind: 'refused'; code: string } | { kind: 'unknown' };
export type StopBecame = { kind: 'done' } | { kind: 'refused'; code: string } | { kind: 'unknown' };

export interface TalkReader {
  onSnapshot: (talk: TalkView) => void;
  onChange: (change: TalkChange) => void;
  onFailed: () => void;
}

/** Everything a conversation needs from outside the page. */
export interface TalkWire {
  open: (opening: TalkOpening) => Promise<TalkOpened>;
  read: (terminal: string, reader: TalkReader) => () => void;
  send: (message: { terminal: string; id: string; text: string; says: string | null }) => Promise<SendBecame>;
  stop: (terminal: string) => Promise<StopBecame>;
  answer: (ask: string, answer: GivenAnswer, by: SaidToAnswer) => Promise<AnswerBecame>;
  step: (terminal: string, step: string) => Promise<KeptDetail | 'unread'>;
  end: (terminal: string) => Promise<void>;
}

