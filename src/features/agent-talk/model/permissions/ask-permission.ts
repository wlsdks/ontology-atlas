import type { Offer } from '@/shared/contract/task-asks';

import type { TaskBaselineCaptureResult } from '../tauri-task-baseline';
import type { TalkTurnStart } from '../turns/talk-turn';
import type { TalkPermissionRequest } from './permission-request';

export interface PendingPermission {
  request: TalkPermissionRequest;
  origin?: {
    sessionGeneration: number;
    turn: Pick<TalkTurnStart, 'sessionId' | 'vaultRoot' | 'userEventId' | 'text'> | null;
    task: { outcome: string; nonGoals: null; structure: 'unstructured' } | null;
    taskBaseline: TaskBaselineCaptureResult | null;
  };
  /** How many answers to it did not arrive, so that it asks again. */
  lostAnswers?: number;
  /** Answers a choice, by one list of picks for each question; one that does not fit is not taken. */
  choose?: (picked: string[][]) => void;
  /** What the agent offered beside yes and no, and the answer that takes it. */
  offer?: Offer & { take: () => void };
  /** It writes a file that the screen has no use for. Said on the card, and decides nothing. */
  isOutsidePlace?: true;
  /** Passes the user's choice back to the agent. `null` is a rejection. */
  resolve: (optionId: string | null) => void;
}
