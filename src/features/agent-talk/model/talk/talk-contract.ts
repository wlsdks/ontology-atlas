import type { TalkProgramId } from '@/shared/lib/agent-chat/talk/talk-program';
import type { Acts } from '@/shared/lib/atlas-client/call';
import type { AnsweringAccount, EarlierLines, FixCommands, GivenAnswer, HandOfTalk, KeptDetail, LeftRunning, ListedTalk, StandInModel, TalkChange, TalkCommand, TalkConversation, TalkHeld, TalkModelsOffered, TalkPanel, TalkProgram, TalkRun, TalkSent, TalksOf, TalkView, TurnLimit, WrittenBy } from '@/shared/contract/task-asks';

/** What a panel opens a conversation with. */
export interface TalkOpening {
  /** The page's own, a UUID: the same one opens once. */
  id: string;
  folder: string;
  program: TalkProgramId;
  conversation: TalkConversation;
  /** On whose list it stands. */
  panel: TalkPanel;
  /** `null` starts the program at its input line, with nothing sent. */
  message: string | null;
  instructions: string;
  /** As every panel lists them for its agent: Atlas's own by its name, and the connectors. */
  servers: readonly unknown[];
  /** `the-persons`: what the person's own settings of Claude Code say. */
  mode: 'the-persons' | 'plan';
  /** For this conversation alone. `null`: what the person's own settings say, or what it ran with before. */
  model: string | null;
  /** How long the model thinks, by the program's own word. `null` as for the model. */
  effort: string | null;
  run: TalkRun;
  /** What `message` lets Claude Code do. */
  limit: TurnLimit;
  /** What the whole conversation lets it do at most. */
  limitOfTalk: TurnLimit;
  /** It asks before each write also when it is gone on with later. */
  keepsAsking: boolean;
  /** Whether its agent may use the person's apps, where Atlas has a hand for it. */
  mayHaveHand: boolean;
  /** Who wrote `message`; `null` keeps the hand from it. */
  handFor: WrittenBy | null;
}

export type OpenRefusal = Acts['talk_open']['code'];

/** Claude Code cannot go on with the conversation, so only a new one helps. */
export const CANNOT_GO_ON = 'talk-open-cannot-go-on' satisfies OpenRefusal;
/** Another terminal has it open at this moment, which only the person can want. */
export const RUNS_ELSEWHERE = 'talk-open-runs-elsewhere' satisfies OpenRefusal;

export type TalkOpened =
  | { kind: 'opened'; terminal: string; fixCommands: FixCommands | null; hand: HandOfTalk; standsIn: StandInModel | null }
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

/** The conversations of a folder, the newest first. `isWhole`: false where some of them, or all, could not be read. */
export interface TalksHere {
  talks: readonly ListedTalk[];
  isWhole: boolean;
}

/** Everything a conversation needs from outside the page. */
export interface TalkWire {
  open: (opening: TalkOpening) => Promise<TalkOpened>;
  read: (terminal: string, reader: TalkReader) => () => void;
  send: (message: { terminal: string; id: string; text: string; says: string | null; limit: TurnLimit; handFor: WrittenBy | null }) => Promise<SendBecame>;
  stop: (terminal: string) => Promise<StopBecame>;
  /** Changes the limit of the conversation in `terminal`. `from-its-next-start`: its agent was ended, with the turn that ran and what it had left running. `not-held`: nobody can say that it holds. */
  hold: (terminal: string, limitOfTalk: TurnLimit, keepsAsking: boolean) => Promise<TalkHeld | 'not-held'>;
  answer: (ask: string, answer: GivenAnswer) => Promise<AnswerBecame>;
  step: (terminal: string, step: string) => Promise<KeptDetail | 'unread'>;
  /** Which commands of its agent run on after its turn, and end with the terminal. */
  leftRunning: (terminal: string) => Promise<LeftRunning>;
  end: (terminal: string) => Promise<void>;
  /** What the account the program is signed in with has. `not-told`: it did not say, and its own settings name the model. */
  models: (program: TalkProgram, folder: string) => Promise<TalkModelsOffered | 'not-told'>;
  /** The person's own commands of Claude Code, none where no conversation of the folder tells them yet. */
  commands: (of: TalksOf) => Promise<TalkCommand[]>;
  /** The files and folders whose names fit `typed`, the best first; a folder ends with `/`. None where they could not be read in time. */
  files: (of: TalksOf, typed: string) => Promise<string[]>;
  /** Which account of Claude Code answers in the conversation `opened`, or in one that begins now. `null` where there is one alone, or nobody can say. */
  account: (of: TalksOf, opened: string | null) => Promise<AnsweringAccount | null>;
  /** Those of the folder's panels, also of before Atlas was closed. It starts nothing. */
  list: (of: TalksOf) => Promise<TalksHere>;
  /** Under which `read` tells the conversation, whether or not its agent runs, and what a turn that runs may do. */
  show: (of: TalksOf, panel: TalkPanel, id: string) => Promise<{ terminal: string; limit: TurnLimit } | 'lost'>;
  /** The lines before `line`. */
  before: (terminal: string, line: string) => Promise<EarlierLines | 'lost'>;
}

