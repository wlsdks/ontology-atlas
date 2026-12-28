import { useState } from 'react';

import {
  EMPTY_RUNNING_MEMORY,
  runningBoardOf,
  withoutNames,
  type HandSigns,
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

/**
 * The board from one set of reads, with what it remembers between them (arrival order, what it knew
 * of an agent that left, and the load samples' signs in `hands`), in page memory only. With `namesOn`
 * false the memory keeps no name either.
 */
export function useRunningBoard(input: RunningBoardInput, hands: ReadonlyMap<number, HandSigns>, namesOn: boolean): RunningBoard {
  const [state, setState] = useState<BoardState | null>(null);
  if (state && state.input === input && state.hands === hands) return state.board;
  const before = state?.memory ?? EMPTY_RUNNING_MEMORY;
  const { board, memory } = runningBoardOf(input, { ...(namesOn ? before : withoutNames(before)), hands });
  setState({ input, hands, memory, board });
  return board;
}
