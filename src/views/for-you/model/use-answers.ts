import { useMemo } from 'react';

import { docsVaultAddress } from '@/entities/docs-vault';
import { answerDraftKey, useAnswerDrafts } from '@/features/question-answer';
import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import type { AppAddress } from '@/shared/lib/navigation/app-address';

import type { ForYouAnswers } from '../ui/question/QuestionStage';
import { forYouRowAddress } from './for-you-row-address';

/** What the page answers questions with: the drafts both screens share, and where its links go. */
export function useAnswers(rootPath: string | null, open: (address: AppAddress) => void): ForYouAnswers {
  const [drafts, changeDrafts] = useAnswerDrafts();
  return useMemo<ForYouAnswers>(() => ({
    agent: null,
    folder: 'free',
    turnOf: () => null,
    draftOf: (row) => drafts[answerDraftKey(rootPath, row)] ?? '',
    onDraft: (row, text) => changeDrafts((held) => ({ ...held, [answerDraftKey(rootPath, row)]: text })),
    onSend: () => undefined,
    onCancel: () => undefined,
    onStop: () => undefined,
    onUndo: () => undefined,
    onOpenDocument: (row) => open(docsVaultAddress({ slug: row.slug })),
    onOpenConversation: (row) => open(forYouRowAddress(row)),
    onConnect: () => open(AGENTS_CHAT_ADDRESS),
  }), [changeDrafts, drafts, open, rootPath]);
}
