import type { Acts } from '@/shared/lib/atlas-client/call';
import type { GivenAnswer, KeptDetail, TalkChange, TalkConversation, TalkRun, TalkSent, TalkView, TurnLimit } from '@/shared/contract/task-asks';

/** What a panel opens a conversation with. */
export interface TalkOpening {
  /** The page's own, a UUID: the same one opens once. */
  id: string;
  folder: string;
  conversation: TalkConversation;
  message: string;
  instructions: string;
  /** As every panel lists them for its agent: Atlas's own by its name, and the connectors. */
  servers: readonly unknown[];
  /** `the-persons`: what the person's own settings of Claude Code say. */
  mode: 'the-persons' | 'plan';
  run: TalkRun;
  /** What `message` lets Claude Code do. */
  limit: TurnLimit;
  /** What the whole conversation lets it do at most. */
  limitOfTalk: TurnLimit;
}

export type OpenRefusal = Acts['talk_open']['code'];

/** Claude Code cannot go on with the conversation, so only a new one helps. */
export const CANNOT_GO_ON = 'talk-open-cannot-go-on' satisfies OpenRefusal;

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
  send: (message: { terminal: string; id: string; text: string; says: string | null; limit: TurnLimit }) => Promise<SendBecame>;
  stop: (terminal: string) => Promise<StopBecame>;
  /** Changes the limit of the conversation in `terminal`. `false`: nobody can say that it holds. */
  hold: (terminal: string, limitOfTalk: TurnLimit) => Promise<boolean>;
  answer: (ask: string, answer: GivenAnswer) => Promise<AnswerBecame>;
  step: (terminal: string, step: string) => Promise<KeptDetail | 'unread'>;
  end: (terminal: string) => Promise<void>;
}

