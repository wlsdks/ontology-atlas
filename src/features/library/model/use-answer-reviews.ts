import { useEffect, useMemo, useState } from 'react';

import type { AnswerReview, AnswerReviews } from '@/shared/lib/open-vault/library-protocol';

import { useLibraryAnswer } from './use-library-answer';
import type { LibraryUiModel } from './use-library-model';

const NONE: ReadonlyMap<string, AnswerReview> = new Map();

/**
 * The saved answers that ask to be looked at again, by slug, as Rust weighs them. It reads the
 * sources that may be about a question a few at a time, so this asks until all are read; until
 * then the last whole answer about the folder stands.
 */
export function useAnswerReviews(asked: LibraryUiModel['asked']): ReadonlyMap<string, AnswerReview> {
  const [round, setRound] = useState(0);
  // A new question object is what asks again.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const question = useMemo(() => ({ asks: 'answer-reviews' as const }), [round]);
  const { held, isCurrent } = useLibraryAnswer(asked, question);
  const reply = held?.reply ?? null;
  const openId = asked?.at.openId ?? null;
  const [whole, setWhole] = useState<{ openId: typeof openId; reply: AnswerReviews } | null>(null);
  if (reply && !reply.isReading && whole?.reply !== reply) setWhole({ openId, reply });
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the answer says that Rust has more to read, and only asking again reads it.
    if (isCurrent && reply?.isReading) setRound((current) => current + 1);
  }, [isCurrent, reply]);
  const shown = whole?.openId === openId ? whole.reply : reply;
  return useMemo(() => (shown ? new Map(shown.reviews.map((review) => [review.slug, review])) : NONE), [shown]);
}
