import { useState } from 'react';

import {
  EMPTY_RUNNING_MEMORY,
  runningBoardOf,
  type HandSigns,
  type RunningAgent,
  type RunningBoard,
  type RunningBoardInput,
  type RunningMemory,
} from '@/shared/lib/work-status/signals/running-board';

interface BoardState {
  input: RunningBoardInput;
  hands: ReadonlyMap<number, HandSigns>;
  memory: RunningMemory;
  board: RunningBoard;
}

export interface ShownBoard {
  board: RunningBoard;
  /** What the reads say now, whatever the person's hand is on. */
  fresh: RunningBoard;
}

/**
 * The board shown while the pointer or focus is in the list: every row keeps its group, place and
 * height; a row whose group and line count still hold takes its fresh words, and so does a row whose
 * fold the person just opened or closed, since that change is their own act. Rows that arrive wait
 * until the person leaves. O(agents).
 */
export function heldBoardOf(held: RunningBoard, fresh: RunningBoard): RunningBoard {
  const freshByKey = new Map<string, RunningAgent>(fresh.groups.flatMap(group => group.agents.map(agent => [agent.key, agent] as const)));
  return {
    counts: fresh.counts,
    groups: held.groups.map(group => ({
      key: group.key,
      agents: group.agents.map(agent => {
        const now = freshByKey.get(agent.key);
        if (!now || now.group !== agent.group) return agent;
        return now.lines === agent.lines || now.fold?.open !== agent.fold?.open ? now : agent;
      }),
    })),
  };
}

/**
 * Running's board from one set of reads, with what it remembers between them (arrival order, the
 * agents that ended, and the load samples' signs in `hands`), in page memory only. `held` keeps
 * every row of `board` where it is (`heldBoardOf`); `fresh` is never held.
 */
export function useRunningBoard(input: RunningBoardInput, hands: ReadonlyMap<number, HandSigns>, held: boolean): ShownBoard {
  const [state, setState] = useState<BoardState | null>(null);
  const [heldAt, setHeldAt] = useState<RunningBoard | null>(null);
  let current = state;
  if (!current || current.input !== input || current.hands !== hands) {
    const { board, memory } = runningBoardOf(input, { ...(current?.memory ?? EMPTY_RUNNING_MEMORY), hands });
    current = { input, hands, memory, board };
    setState(current);
  }
  if (held && heldAt === null) setHeldAt(current.board);
  if (!held && heldAt !== null) setHeldAt(null);
  return { board: held && heldAt ? heldBoardOf(heldAt, current.board) : current.board, fresh: current.board };
}
