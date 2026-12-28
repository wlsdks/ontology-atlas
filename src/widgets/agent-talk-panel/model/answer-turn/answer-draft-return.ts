import type { AnswerDrafts } from '@/features/question-answer';

import { answerTurns } from './answer-turn-store';
import type { AnswerTurn } from './answer-turns';

/**
 * The half-written answer after a turn moved on, or `null` to leave it. An answer its document holds
 * empties the field, unless the person has already typed another; an undone one comes back as
 * typed, unless they have. In every other end the words never left the field: of a `lost` answer
 * the draft is the only copy.
 */
export function draftAfter(was: AnswerTurn, now: AnswerTurn, draft: string): string | null {
  if (was.phase !== 'settled' && now.phase === 'settled') {
    const taken = now.outcome === 'written' || now.outcome === 'keptOpen';
    return taken && draft === now.typed ? '' : null;
  }
  if (was.phase !== 'undone' && now.phase === 'undone') return draft.trim() === '' ? now.typed : null;
  return null;
}

/** Follows one sent answer with its draft until the turn is let go or sent again, whether or not a screen shows it. */
export function followDraft(key: string, changeDrafts: (change: (drafts: AnswerDrafts) => AnswerDrafts) => void): void {
  let was = answerTurns.read().get(key);
  if (!was) return;
  const stop = answerTurns.subscribe(() => {
    const now = answerTurns.read().get(key);
    if (!was || !now || now.startedAt !== was.startedAt) {
      stop();
      return;
    }
    const before = was;
    was = now;
    if (before.phase === now.phase) return;
    changeDrafts((drafts) => {
      const next = draftAfter(before, now, drafts[key] ?? '');
      return next === null ? drafts : { ...drafts, [key]: next };
    });
  });
}
