import type { useWorkRunSnapshot, workRuns } from '@/features/work-run';
import type { AnswerTurn } from '@/widgets/agent-talk-panel';

type Door = Parameters<typeof workRuns.openTurnDoor>[0];

/**
 * The run card's door to the conversation an answer went through: a run of the same dock opens it.
 * `null` when it cannot open there: the agent never began, Atlas now talks to another tool in this
 * folder (`dock` names the one it would open), or no run of that dock is left. O(runs).
 */
export function conversationDoorOf(runs: ReturnType<typeof useWorkRunSnapshot>['runs'], turn: AnswerTurn, dock: string): Door | null {
  if (turn.sessionId === null || turn.keepKey !== dock) return null;
  const run = [...runs.values()].findLast((entry) => entry.kind === 'turn' && entry.run.owner === dock);
  return run?.kind === 'turn' ? { turnId: run.run.id, kind: 'conversation' } : null;
}
