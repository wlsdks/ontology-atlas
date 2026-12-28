import type { HandOfTalk, TalkView } from '@/shared/contract/task-asks';

import type { TalkProgramId } from '@/shared/lib/agent-chat/talk/talk-program';

import type { NeedsTerminal } from './standing-of-talk';

/** What a conversation of the person's own program has beside its rows: its terminal, and what stands there. */
export interface SessionTalk {
  program: TalkProgramId;
  /** `null` while none runs: the next message opens it, or `openTerminal`. */
  terminal: string | null;
  /** Starts the program at its input line, on what the next message would start it with, and sends nothing. `false`: none came of it. */
  openTerminal: () => Promise<boolean>;
  /** The trouble that stands is of `openTerminal`, and of no message. */
  isTerminalRefused: boolean;
  /** It looks for its conversation of before, whose agent may still run: no other may start in its folder until it knows. */
  isRejoining: boolean;
  /** Whether its agent has the hand. `null` before this panel opened one for the conversation on screen. */
  hand: HandOfTalk | null;
  /** Its start found no conversation to go on with, or the person asked for a new one: no rows are on their way. */
  beginsBlank: boolean;
  needs: NeedsTerminal;
  /** The last message, where that was a command: its menu or result shows in the terminal. */
  command: string | null;
  view: Pick<TalkView, 'stands' | 'sending' | 'stopping'> | null;
  /** The message that began the last turn; its row already stands in the conversation. */
  turnMessage: string | null;
  /** What was sent and no turn has taken up yet, first first. */
  waiting: readonly { id: string; text: string }[];
  /** Follows the conversation, for the box that writes to it. */
  heard: { subscribe: (listener: () => void) => () => void; read: () => { talk: TalkView | null } };
  /** Sends what the person wrote while a turn runs; the agent takes it up after that. `false`: it did not go, and stays with whoever wrote it. */
  queue: (text: string) => Promise<boolean>;
  /** The conversation of the list that stands here now. It is another than the one opened once that was cleared. */
  shows: string | null;
  /** The person was told that the conversation runs in another terminal too, and wants it here as well. */
  goOnHereToo: () => void;
  /** Has the choices name the models of the account, where the program says which. */
  readModels: () => void;
}
