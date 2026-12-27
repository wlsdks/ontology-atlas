import type { TalkEvent, TalkSessionStatus } from '../conversation/talk-events';
import type { TaskBaselineCaptureResult } from '../tauri-task-baseline';

export interface TalkTurnStart {
  runtimeId: string;
  sessionId: string;
  vaultRoot: string | null;
  userEventId: string;
  text: string;
  startedAt: string;
}

export interface TalkTurnCompletion extends TalkTurnStart {
  endedAt: string;
  outcome: 'completed' | 'cancelled' | 'failed';
  stopReason: string | null;
  events: readonly TalkEvent[];
}

export interface ActiveTurn {
  start: TalkTurnStart;
  /**
   * Set where the agent began the turn by itself, with no prompt, as when a command it had left in
   * the background ended: the status the conversation returns to. Its `start` names the request it goes on with.
   */
  own: TalkSessionStatus | null;
  observer: ((turn: TalkTurnCompletion) => void | Promise<void>) | null;
  cancelRequested: boolean;
  taskBaseline: TaskBaselineCaptureResult | null;
  /** A source-bound investigation the app composed; it asks for no edits, so every write shows its card. */
  investigation: boolean;
  readOnly: boolean;
  outlivesScreen: boolean;
  /** The request went to the agent. */
  isPrompted: boolean;
  /** Stop was pressed: every later request of the turn is refused and nothing answers for it. */
  stopping: boolean;
  /** Concept files this turn removed, counted against the budget a turn spends without a card. */
  removedConcepts: string[];
  /** The person chose "allow the rest of this turn" on the budget's card. */
  removalsAllowed: boolean;
  /** The line saying undo is not ready, and so every write asks, is shown once per turn. */
  undoNoticeShown: boolean;
  /** The snapshot this turn took, which its end closes; null without one. */
  undoTurnId: string | null;
}

/** What a turn the agent begins by itself takes over from the one before. */
export type PastTurn = Pick<ActiveTurn, 'start' | 'investigation' | 'readOnly'>;

/**
 * Copies of the events from the turn's own user row to the end; none once that row is gone.
 * O(current-turn events), with one preallocated snapshot array.
 */
export function turnEventsSnapshot(currentEvents: readonly TalkEvent[], userEventId: string): TalkEvent[] {
  const index = currentEvents.findIndex((event) => event.kind === 'user' && event.id === userEventId);
  const turnEvents = new Array<TalkEvent>(index < 0 ? 0 : currentEvents.length - index);
  for (let offset = 0; offset < turnEvents.length; offset += 1) {
    turnEvents[offset] = { ...currentEvents[index + offset] };
  }
  return turnEvents;
}
