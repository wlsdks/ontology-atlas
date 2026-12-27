import type { TalkTurn } from '@/shared/contract/task-asks';
import { announceUndoChanges, noteAppKeptUndoTurn } from '@/shared/lib/agent-undo';
import { openAppWriteWindow } from '@/shared/lib/edit-provenance/app-write-windows';

import type { TalkEvent } from '../conversation/talk-events';

export interface UndoFollowed {
  /** What the talk says of the turn's undo, and the line for one that has none. */
  told: (turn: TalkTurn) => readonly TalkEvent[];
  ended: () => void;
}

/** Follows the undo of one turn, which Atlas takes and closes below the page. */
export function followUndo(rootPath: string, conversationId: string): UndoFollowed {
  const kept = noteAppKeptUndoTurn(rootPath, conversationId);
  const closeWrites = openAppWriteWindow(rootPath);
  let isTaken: boolean | null = null;
  return {
    told({ id, undo }) {
      if (undo === null) return [];
      if (isTaken === null) kept.opened(isTaken = undo.kind === 'ready');
      return undo.kind === 'ready' ? [] : [{ kind: 'notice', id: `no-undo:${id}`, text: 'talk-no-undo', detail: undo.why }];
    },
    ended() {
      kept.ended();
      closeWrites();
      // Whoever waits for the list of this turn hears of its end where no copy was taken too.
      if (isTaken !== true) announceUndoChanges(conversationId);
    },
  };
}
