import type { Change, TurnId, TurnOutcome } from '@/shared/contract/conversations';
import { noteAppKeptUndoTurn } from '@/shared/lib/agent-undo';
import { openAppWriteWindow } from '@/shared/lib/edit-provenance/app-write-windows';

import type { AcpEvent } from '../conversation/acp-events';
import type { TaskBaselineCaptureResult } from '../tauri-task-baseline';
import { keepToolOutput, type ToolOutputEvidence } from '../tool-calls/tool-output';
import { turnEventsSnapshot, type AcpTurnCompletion, type AcpTurnStart } from '../turns/acp-turn';

/** What the page keeps of a turn beside what the app tells of it. */
export interface HeldTurn {
  conversation: string;
  start: AcpTurnStart;
  /** What its row says beside the text, until the app tells of the row. */
  shownAs: Pick<Extract<AcpEvent, { kind: 'user' }>, 'shown' | 'fromPerson'>;
  /** The app's name for it, once told. */
  id: TurnId | null;
  /** The app told that it is worked on. */
  isHeard: boolean;
  /** Its request stands among the rows. */
  isClaimed: boolean;
  /** Rows up to here are of an earlier turn. */
  after: number;
  observer: ((turn: AcpTurnCompletion) => void | Promise<void>) | null;
  investigation: boolean;
  readOnly: boolean;
  outlivesScreen: boolean;
  isStopping: boolean;
  taskBaseline: TaskBaselineCaptureResult | null;
  writes: TurnWrites | null;
  /** What an analysis reads of answers too large for their row, by the call. */
  largeAnswers: Map<string, ToolOutputEvidence>;
}

export type TurnTerms = Pick<HeldTurn, 'observer' | 'investigation' | 'readOnly' | 'outlivesScreen'>;

export const newTurn = (conversation: string, start: AcpTurnStart, after: number, terms: TurnTerms): HeldTurn => ({
  conversation, start, after, shownAs: {}, id: null, isHeard: false, isClaimed: false, isStopping: false, taskBaseline: null, writes: null, largeAnswers: new Map(), ...terms,
});

interface TurnWrites {
  end: () => void;
}

/** From here a change in the folder is this turn's own. The app itself opens and closes the undo behind it. */
export function turnWrites(root: string, sessionId: string, isUndoable: boolean): TurnWrites {
  const undo = noteAppKeptUndoTurn(root, sessionId);
  undo.opened(isUndoable);
  const closeWindow = isUndoable ? null : openAppWriteWindow(root);
  return {
    end() {
      closeWindow?.();
      undo.ended();
    },
  };
}

type Ending = Pick<AcpTurnCompletion, 'outcome' | 'stopReason'>;

export function endingOf(outcome: TurnOutcome | null): Ending {
  switch (outcome?.kind) {
    case undefined:
    case 'completed': return { outcome: 'completed', stopReason: 'end_turn' };
    case 'stopped':
    case 'on-refusal': return { outcome: 'cancelled', stopReason: 'cancelled' };
    case 'cut-short': return { outcome: 'failed', stopReason: outcome.reason };
    case 'failed': return { outcome: 'failed', stopReason: outcome.trouble.kind === 'program-ended' ? 'process_exited' : null };
  }
}

/** Keeps what an analysis reads of an answer too large for its row, and nothing where nobody watches. */
export function noteLargeAnswer(turn: HeldTurn | null, { call, output }: Extract<Change, { kind: 'large-answer' }>): void {
  if (!turn?.observer) return;
  const { evidence } = keepToolOutput(output, { evidence: true });
  if (evidence) turn.largeAnswers.set(call, evidence);
}

/** Hands what the turn did to whoever watched it. A failure to keep it says nothing of the turn itself. */
export async function tellObserver({ start, observer, isStopping, largeAnswers }: HeldTurn, { outcome, stopReason }: Ending, events: readonly AcpEvent[]): Promise<string | null> {
  if (!observer) return null;
  try {
    await observer({
      ...start,
      endedAt: new Date().toISOString(),
      outcome: isStopping ? 'cancelled' : outcome,
      stopReason,
      events: turnEventsSnapshot(events, start.userEventId).map((event) => (
        event.kind === 'tool' && largeAnswers.has(event.id) ? { ...event, outputEvidence: largeAnswers.get(event.id) } : event
      )),
    });
    return null;
  } catch (error) {
    return `analysis-archive: ${error instanceof Error ? error.message : String(error)}`;
  }
}
