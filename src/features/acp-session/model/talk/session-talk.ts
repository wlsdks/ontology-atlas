import type { TalkView } from '@/shared/contract/task-asks';

import type { NeedsTerminal } from './standing-of-talk';

/** What a conversation of the person's own Claude Code has beside its rows: its terminal, and what stands there. */
export interface SessionTalk {
  /** `null` while none runs: the next message opens it. */
  terminal: string | null;
  needs: NeedsTerminal;
  view: Pick<TalkView, 'stands' | 'sending' | 'stopping'> | null;
  /** The message that began the turn under way; its row already stands in the conversation. */
  turnMessage: string | null;
  /** Follows the conversation, for the box that writes to it. */
  heard: { subscribe: (listener: () => void) => () => void; read: () => { talk: TalkView | null } };
  /** Sends what the person wrote while a turn runs; Claude Code takes it up after that. `false`: it did not go, and stays with whoever wrote it. */
  queue: (text: string) => Promise<boolean>;
}
