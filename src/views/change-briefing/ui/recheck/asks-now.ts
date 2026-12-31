import { isSettled } from '@/features/library-rounds';
import type { AgentReading } from '../../model/use-agent-readings';
import { documentOf, type Question } from '../../model/review-queue';
import { canMarkStillTrue } from '../../model/recheck-triage';
import type { RecheckBoard } from '../../model/use-recheck-board';
import type { RecheckReading } from '../../model/use-recheck';
import type { ReviewQueue } from '../../model/use-review-queue';

/** Whether the rows are still being read, so nothing can be said of them. */
export function isListUnread(reading: RecheckReading, board: RecheckBoard, queue: ReviewQueue): boolean {
  return reading.unread || board.ungrouped || (board.triage.total > 0 && !queue.isReady);
}

/** Whether the list stands beside a pane, which then fill the page and scroll each on its own: a question, one the agent confirmed, or an agent that reads. */
export function fillsPage(reading: RecheckReading, board: RecheckBoard, queue: ReviewQueue, agent: AgentReading): boolean {
  return !isListUnread(reading, board, queue) && (queue.question !== null || agent.confirmed.length > 0 || agent.handover !== null);
}

/** Whether corrected words of the document wait on the branch beside the default one, so no answer counts here before they are merged. */
export const awaitsMerge = (board: RecheckBoard, row: Question['row']) => board.aside?.reworded.includes(documentOf(row) ?? '') ?? false;

/** The questions an agent could answer and has not settled: about code alone, with a change to show, of a document nothing else waits in. */
export function waitsForAgent(queue: ReviewQueue, board: RecheckBoard): Question[] {
  return queue.listed.filter(({ row, reading }) => {
    if ((reading !== null && isSettled(reading)) || !canMarkStillTrue(row) || row.isKept || board.uncommitted.has(row.docSlug!) || awaitsMerge(board, row)) return false;
    const changes = board.changesOf(row);
    return changes === null || !changes.areFilesRead || changes.comparedFrom !== null;
  });
}
