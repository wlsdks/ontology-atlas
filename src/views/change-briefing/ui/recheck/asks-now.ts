import type { Question } from '../../model/review-queue';
import { canMarkStillTrue } from '../../model/recheck-triage';
import type { RecheckBoard } from '../../model/use-recheck-board';
import type { RecheckReading } from '../../model/use-recheck';
import type { ReviewQueue } from '../../model/use-review-queue';

/** Whether the rows are still being read, so nothing can be said of them. */
export function isListUnread(reading: RecheckReading, board: RecheckBoard, queue: ReviewQueue): boolean {
  return reading.unread || board.ungrouped || (board.triage.total > 0 && !queue.isReady);
}

/** Whether a question stands on the page: its list and its document then fill it, and each scrolls on its own. */
export function asksNow(reading: RecheckReading, board: RecheckBoard, queue: ReviewQueue): boolean {
  return queue.question !== null && !isListUnread(reading, board, queue);
}

/** The questions an agent could answer that none has read: about code alone, of a document nothing else waits in. */
export function waitsForAgent(queue: ReviewQueue, board: RecheckBoard): Question[] {
  return queue.listed.filter(({ row, reading }) => reading === null && canMarkStillTrue(row) && !row.isKept && !board.uncommitted.has(row.docSlug!));
}
