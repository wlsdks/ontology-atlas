import type { GivenAnswer, KeptDetail, OpenAsk, Step, TalkChange, TalkSent, TalkView } from '@/shared/contract/task-asks';

/**
 * What the talk of a panel says beyond the generated contract, whose types take its place as soon as Rust
 * writes them. Each part may be missing until then, and a missing one never lets anything pass.
 */
export interface AskOfTalk extends OpenAsk {
  /** The tool is one of Atlas's own server. */
  isAtlas?: boolean;
  /** Everything the tool was given, as JSON. */
  arguments?: { json: string; isCut: boolean };
}

export type StepOfTalk = Step & { isAtlas?: boolean };

export type ViewOfTalk = TalkView & {
  /** The mode and the model Claude Code last named; `null` where it named none. */
  mode?: string | null;
  model?: string | null;
};

/** Who gave an answer. What Rust's own rule answers never passes through the page. */
export type AnsweredBy = 'person' | 'setting' | 'screen-rule';

export type OpenKind = { kind: 'asks' } | { kind: 'fix'; fixId: string } | { kind: 'no-tool' };

export interface TalkOpening {
  /** The page's own, a UUID: the same one opens once. */
  id: string;
  folder: string;
  program: 'claude-code';
  conversation: { kind: 'new' } | { kind: 'go-on'; session: string };
  message: string;
  instructions: string;
  servers: readonly unknown[];
  map: string | null;
  mode: 'default' | 'plan';
  model: string | null;
  account: string | null;
  kind: OpenKind;
  size: { cols: number; rows: number };
}

export const OPEN_REFUSALS = ['not-here-yet', 'folder-not-granted', 'session-already-open', 'too-many-terminals', 'safety-not-handed-over', 'going-on-refused'] as const;
export type OpenRefusal = (typeof OPEN_REFUSALS)[number];

export type TalkOpened =
  | { kind: 'opened'; terminal: string; session: string }
  | { kind: 'refused'; why: OpenRefusal }
  | { kind: 'unknown' };

/** `gone`: it no longer waited, so nothing was sent. `unknown`: nobody can tell. */
export type AnswerBecame = 'done' | 'gone' | 'failed' | 'unknown';
export type SendBecame = TalkSent | { kind: 'refused'; code: string } | { kind: 'unknown' };
export type StopBecame = { kind: 'done' } | { kind: 'refused'; code: string } | { kind: 'unknown' };

export interface TalkReader {
  onSnapshot: (talk: ViewOfTalk) => void;
  onChange: (change: TalkChange) => void;
  onFailed: () => void;
}

/** Everything a conversation needs from outside the page. */
export interface TalkWire {
  open: (opening: TalkOpening) => Promise<TalkOpened>;
  read: (terminal: string, reader: TalkReader) => () => void;
  send: (message: { terminal: string; id: string; text: string; says: string | null }) => Promise<SendBecame>;
  stop: (terminal: string) => Promise<StopBecame>;
  answer: (ask: string, answer: GivenAnswer, by: AnsweredBy) => Promise<AnswerBecame>;
  step: (terminal: string, step: string) => Promise<KeptDetail | 'unread'>;
  end: (terminal: string) => Promise<void>;
}

