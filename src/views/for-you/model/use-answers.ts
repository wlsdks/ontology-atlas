import { useEffect, useRef, useState } from 'react';
import { useLocale } from 'use-intl';

import { docsVaultAddress } from '@/entities/docs-vault';
import { useAnswerDrafts } from '@/features/question-answer';
import { AGENTS_CHAT_ADDRESS, DESTINATION_ADDRESS } from '@/shared/config/destinations';
import type { AppAddress } from '@/shared/lib/navigation/app-address';
import { headingAnchorSlug } from '@/shared/lib/vault-document/heading-anchor';
import { answerTurnKey, answerTurns, useFolderAgents, useUnverifiedConversation, type AnswerTurn } from '@/widgets/acp-chat-panel';

import type { ForYouAnswers, SendRefusal } from '../ui/question/QuestionStage';
import { followDraft } from './answer-draft-return';
import { answerSectionOf, folderForAnswers, isUnderWay, questionStandingOf } from './answer-turn';
import { asksQuestion, type ForYouQuestionRow } from './for-you-row';
import { forYouRowAddress } from './for-you-row-address';
import { forgetAnswer, keepSentRow } from './sent-answers';

/**
 * What the page answers questions with: the folder's Unverified conversation, the half-written
 * answers, and the turns the page draws. `onGone` runs when a question left its document
 * before its answer went; `selectedKey` is the row the person has open.
 */
export function useAnswers({ rootPath, turns, selectedKey, open, onGone }: {
  rootPath: string | null;
  turns: ReadonlyMap<string, AnswerTurn>;
  selectedKey: string | null;
  open: (address: AppAddress) => void;
  onGone: () => void;
}): ForYouAnswers {
  const locale = useLocale();
  const conversation = useUnverifiedConversation(rootPath);
  const folder = folderForAnswers(useFolderAgents(rootPath), turns);
  const [drafts, changeDrafts] = useAnswerDrafts();
  /** Why the last press sent nothing, by its question. */
  const [refused, setRefused] = useState<{ key: string; why: SendRefusal } | null>(null);
  // The folder now says it itself, and will say when it is over.
  if (refused && folder === refused.why) setRefused(null);

  // A result the person had open is seen: leaving the page lets it go. One that came meanwhile waits here.
  const seen = useRef(new Map<string, AnswerTurn>());
  useEffect(() => {
    for (const turn of turns.values()) if (!isUnderWay(turn) && asksQuestion(selectedKey, turn)) seen.current.set(turn.key, turn);
  }, [selectedKey, turns]);
  useEffect(() => {
    const held = seen.current;
    return () => {
      for (const [key, turn] of held) {
        const now = answerTurns.read().get(key);
        if (now?.startedAt === turn.startedAt && now.undo !== 'running') forgetAnswer(key);
      }
      held.clear();
    };
  }, []);

  const keyOf = (row: Pick<ForYouQuestionRow, 'slug' | 'statement'>) => answerTurnKey(rootPath ?? '', row.slug, row.statement);
  const send = async (row: ForYouQuestionRow) => {
    const key = keyOf(row);
    setRefused(null);
    const result = await answerTurns.send({ conversation, slug: row.slug, statement: row.statement, typed: drafts[key] ?? '', locale, from: 'forYou' });
    if (result === 'gone') onGone();
    else if (result === 'sent') {
      keepSentRow(key, row);
      followDraft(key, changeDrafts);
    } else setRefused({ key, why: result });
  };
  return {
    agent: conversation.route === 'agent' ? conversation.runtime?.label ?? null : null,
    checking: rootPath !== null && conversation.route === 'checking',
    folder,
    turnOf: (row) => turns.get(keyOf(row)) ?? null,
    draftOf: (row) => drafts[keyOf(row)] ?? '',
    refusedOf: (row) => (refused?.key === keyOf(row) ? refused.why : null),
    onDraft: (row, text) => {
      setRefused(null);
      changeDrafts((held) => ({ ...held, [keyOf(row)]: text }));
    },
    onSend: (row) => void send(row),
    onCancel: (turn) => answerTurns.cancel(turn.key),
    onStop: (turn) => answerTurns.stop(turn.key),
    onUndo: (turn) => void answerTurns.undo(turn.key),
    onOpenDocument: (row) => {
      const turn = turns.get(keyOf(row)) ?? null;
      // The page sends them to look, so the result and their words wait for them to come back.
      if (turn && questionStandingOf(row, turn) === 'check') seen.current.delete(turn.key);
      const section = answerSectionOf(row.document, turn?.passage ?? null);
      open(docsVaultAddress({ slug: row.slug, hash: section && headingAnchorSlug(section) }));
    },
    // A question gone from its document has no line for Unverified to stand on.
    onOpenConversation: (row) => open(row.left ? DESTINATION_ADDRESS.unverified : forYouRowAddress(row)),
    onConnect: () => open(AGENTS_CHAT_ADDRESS),
  };
}
