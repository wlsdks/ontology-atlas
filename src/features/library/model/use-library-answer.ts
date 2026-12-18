import { useMemo } from 'react';

import type { LibraryQuestion } from '@/shared/lib/open-vault/library-protocol';
import { askOpenVaultLibrary, type LibraryAnswer } from '@/shared/lib/open-vault/tauri-open-vault-library';
import { useHeldAnswer } from '@/shared/lib/open-vault/use-held-answer';

import type { LibraryUiModel } from './use-library-model';

export interface LibraryAnswerHeld<Question extends LibraryQuestion> {
  /** The last answer about this folder and the question it answers; null before the first. */
  held: { question: Question; reply: LibraryAnswer<Question['asks']> } | null;
  /** `held` answers the question asked now, about the rows drawn now. */
  isCurrent: boolean;
}

/**
 * Asks Rust one question beside the rows the model holds, and again whenever either changes. The
 * last answer stays until the next one lands; a caller that must not draw it for another question
 * compares `held.question`. Keep `question` stable (`useMemo`).
 */
export function useLibraryAnswer<Question extends Exclude<LibraryQuestion, { asks: 'rows' }>>(
  asked: LibraryUiModel['asked'],
  question: Question,
): LibraryAnswerHeld<Question> {
  const ask = useMemo(
    () => (asked ? async () => ({ question, reply: await askOpenVaultLibrary(asked.at, asked.language, question) }) : null),
    [asked, question],
  );
  const { held, behind } = useHeldAnswer({ input: question.asks, scope: String(asked?.at.openId), ask });
  return { held: held?.status === 'answered' ? held.value : null, isCurrent: !behind && held?.status === 'answered' };
}
