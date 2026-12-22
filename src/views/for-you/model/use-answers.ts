import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale } from 'use-intl';

import { docsVaultAddress } from '@/entities/docs-vault';
import { useAnswerDrafts } from '@/features/question-answer';
import { AGENTS_CHAT_ADDRESS, DESTINATION_ADDRESS } from '@/shared/config/destinations';
import type { AppAddress } from '@/shared/lib/navigation/app-address';
import { headingAnchorSlug } from '@/shared/lib/vault-document/heading-anchor';
import { answerTurnKey, answerTurns, useFolderAgents, useUnverifiedConversation, type AnswerTurn } from '@/widgets/acp-chat-panel';

import type { ForYouAnswers } from '../ui/question/QuestionStage';
import { followDraft } from './answer-draft-return';
import { answerSectionOf, isUnderWay } from './answer-turn';
import { asksQuestion, type ForYouQuestionRow } from './for-you-row';
import { forYouRowAddress } from './for-you-row-address';
import { forgetAnswer, keepSentRow } from './sent-answers';

/**
 * What the page answers questions with: the folder's Unverified conversation, the drafts both
 * screens share, and the turns the page draws. `onGone` runs when a question left its document
 * before its answer went; `selected` answers which row the person has open.
 */
export function useAnswers({ rootPath, turns, selected, open, onGone }: {
  rootPath: string | null;
  turns: ReadonlyMap<string, AnswerTurn>;
  selected: () => string | null;
  open: (address: AppAddress) => void;
  onGone: () => void;
}): ForYouAnswers & { onSeen: () => void } {
  const locale = useLocale();
  const conversation = useUnverifiedConversation(rootPath);
  const folder = useFolderAgents(rootPath);
  const [drafts, changeDrafts] = useAnswerDrafts();
  const [unread, setUnread] = useState<string | null>(null);

  // A result the person had open is seen: leaving the page lets it go. One that came meanwhile waits here.
  const seen = useRef(new Map<string, AnswerTurn>());
  const latest = useRef({ turns, selected });
  useEffect(() => {
    latest.current = { turns, selected };
  });
  const onSeen = useCallback(() => {
    for (const turn of latest.current.turns.values()) {
      if (!isUnderWay(turn) && asksQuestion(latest.current.selected(), turn)) seen.current.set(turn.key, turn);
    }
  }, []);
  useEffect(onSeen, [onSeen, turns]);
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
    setUnread(null);
    const result = await answerTurns.send({ conversation, slug: row.slug, statement: row.statement, typed: drafts[key] ?? '', locale, from: 'forYou' });
    if (result === 'sent') {
      keepSentRow(key, row);
      followDraft(key, changeDrafts);
    }
    if (result === 'unread') setUnread(key);
    if (result === 'gone') onGone();
  };
  return {
    agent: conversation.route === 'agent' ? conversation.runtime?.label ?? null : null,
    checking: rootPath !== null && conversation.route === 'checking',
    folder,
    turnOf: (row) => turns.get(keyOf(row)) ?? null,
    draftOf: (row) => drafts[keyOf(row)] ?? '',
    unreadOf: (row) => unread === keyOf(row),
    onDraft: (row, text) => {
      setUnread(null);
      changeDrafts((held) => ({ ...held, [keyOf(row)]: text }));
    },
    onSend: (row) => void send(row),
    onCancel: (turn) => answerTurns.cancel(turn.key),
    onStop: (turn) => answerTurns.stop(turn.key),
    onUndo: (turn) => void answerTurns.undo(turn.key),
    onOpenDocument: (row) => {
      const section = answerSectionOf(row.document, turns.get(keyOf(row))?.passage ?? null);
      open(docsVaultAddress({ slug: row.slug, hash: section && headingAnchorSlug(section) }));
    },
    // A question gone from its document has no line for Unverified to stand on.
    onOpenConversation: (row) => open(row.left ? DESTINATION_ADDRESS.unverified : forYouRowAddress(row)),
    onConnect: () => open(AGENTS_CHAT_ADDRESS),
    onSeen,
  };
}
