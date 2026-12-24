import { useState } from 'react';

import {
  EMPTY_RUNNING_MEMORY,
  runningBoardOf,
  withoutNames,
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
 * The board shown while the pointer or focus is in the list: every row keeps its group and place,
 * and takes its fresh words while its state, and so its form, still holds. Rows that arrive wait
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
        return now?.state === agent.state ? now : agent;
      }),
    })),
  };
}

/**
 * Running's board from one set of reads, with what it remembers between them (arrival order, what
 * it knew of an agent that left, and the load samples' signs in `hands`), in page memory only. `held` keeps
 * every row of `board` where it is (`heldBoardOf`); `fresh` is never held. With `namesOn` false
 * the memory keeps no name either.
 */
export function useRunningBoard(input: RunningBoardInput, hands: ReadonlyMap<number, HandSigns>, held: boolean, namesOn: boolean): ShownBoard {
  const [state, setState] = useState<BoardState | null>(null);
  const [heldAt, setHeldAt] = useState<RunningBoard | null>(null);
  let current = state;
  if (!current || current.input !== input || current.hands !== hands) {
    const before = current?.memory ?? EMPTY_RUNNING_MEMORY;
    const { board, memory } = runningBoardOf(input, { ...(namesOn ? before : withoutNames(before)), hands });
    current = { input, hands, memory, board };
    setState(current);
  }
  if (held && heldAt === null) setHeldAt(current.board);
  if (!held && heldAt !== null) setHeldAt(null);
  return { board: held && heldAt ? heldBoardOf(heldAt, current.board) : current.board, fresh: current.board };
}
