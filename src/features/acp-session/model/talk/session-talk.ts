import type { TalkView } from '@/shared/contract/task-asks';

import type { NeedsTerminal } from './standing-of-talk';

/** What a conversation of the person's own Claude Code has beside its rows: its terminal, and what stands there. */
export interface SessionTalk {
  /** `null` while none runs: the next message opens it. */
  terminal: string | null;
  needs: NeedsTerminal;
  view: Pick<TalkView, 'stands' | 'sending' | 'stopping'> | null;
  /** The message that began the last turn; its row already stands in the conversation. */
  turnMessage: string | null;
  /** What was sent and no turn has taken up yet, first first. */
  waiting: readonly { id: string; text: string }[];
  /** It asks before each write though that was switched off: a command may still run in its terminal, so no new one took its place. */
  keepsAsking: boolean;
  /** Follows the conversation, for the box that writes to it. */
  heard: { subscribe: (listener: () => void) => () => void; read: () => { talk: TalkView | null } };
  /** Sends what the person wrote while a turn runs; Claude Code takes it up after that. `false`: it did not go, and stays with whoever wrote it. */
  queue: (text: string) => Promise<boolean>;
}
