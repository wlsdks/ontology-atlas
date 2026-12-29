import { useEffect, useRef, useState } from 'react';
import { useLocale } from 'use-intl';

import { docsVaultAddress, OPENED_FROM_NEEDS_YOU } from '@/entities/docs-vault';
import { useAnswerDrafts } from '@/features/question-answer';
import { useWorkRunSnapshot, workRuns } from '@/features/work-run';
import { AGENTS_CHAT_ADDRESS, DESTINATION_ADDRESS } from '@/shared/config/destinations';
import type { AppAddress } from '@/shared/lib/navigation/app-address';
import { headingAnchorSlug } from '@/shared/lib/vault-document/heading-anchor';
import { answerTurnKey, answerTurns, followDraft, folderAgents, useFolderAgents, useLeftCommand, useUnverifiedConversation, type AnswerTurn, type FolderAgents } from '@/widgets/agent-talk-panel';

import type { ForYouAnswers, SendRefusal } from '../ui/question/QuestionStage';
import type { InHand } from './answered-rows';
import { answerSectionOf, canLetGo, folderForAnswers, isUnderWay } from './answer-turn';
import { asksQuestion, type ForYouQuestionRow } from './for-you-row';
import { conversationDoorOf } from './conversation-door';
import { forYouRowAddress } from './for-you-row-address';
import { useKeptAnswers } from './use-kept-answers';
import { folderAnswersOf, forgetAnswer, keepSentRow } from './sent-answers';

/**
 * What the page answers questions with: the folder's Unverified conversation, the half-written
 * answers, and the turns the page draws. `onGone` runs when a question left its document
 * before its answer went; `selectedKey` is the row the person has open. `onInHand` names the
 * question whose field took the cursor, and `null` once the person sent, moved or let go of its words.
 */
export function useAnswers({ rootPath, turns, selectedKey, open, onGone, onInHand }: {
  rootPath: string | null;
  turns: ReadonlyMap<string, AnswerTurn>;
  selectedKey: string | null;
  open: (address: AppAddress) => void;
  onGone: () => void;
  onInHand: (inHand: InHand | null) => void;
}): ForYouAnswers {
  const locale = useLocale();
  const conversation = useUnverifiedConversation(rootPath);
  const kept = useKeptAnswers(rootPath);
  const { runs } = useWorkRunSnapshot();
  const folder = folderForAnswers(useFolderAgents(rootPath), turns);
  const [drafts, changeDrafts] = useAnswerDrafts();
  const hasWritten = Object.values(drafts).some((words) => words.trim() !== '');
  const leftCommand = useLeftCommand(rootPath, conversation.dockProps.keepKey, hasWritten);
  /** Why the last press sent nothing, by its question. */
  const [refused, setRefused] = useState<{ key: string; why: SendRefusal } | null>(null);
  // The folder now says it itself, and will say when it is over.
  if (refused && (folder === refused.why || leftCommand?.work === refused.why)) setRefused(null);

  // Leaving forgets only what the person moved on from: they leave to check a result, too. By turn, with its start.
  const movedOn = useRef(new Map<string, number>());
  useEffect(() => {
    for (const turn of turns.values()) if (asksQuestion(selectedKey, turn)) movedOn.current.delete(turn.key);
  }, [selectedKey, turns]);
  useEffect(() => {
    const done = movedOn.current;
    return () => {
      for (const [key, startedAt] of done) {
        const now = answerTurns.read().get(key);
        if (now?.startedAt === startedAt && canLetGo(now)) forgetAnswer(key);
      }
      done.clear();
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
  /**
   * The door to a row's conversation while opening it ends nothing: a dock takes the folder from any
   * other conversation in it. An answer under way holds the folder itself, so nothing runs beside it.
   */
  const doorOf = (row: ForYouQuestionRow, now: { turns: typeof turns; folder: FolderAgents; runs: typeof runs }) => {
    const turn = now.turns.get(keyOf(row));
    if (!turn || (!isUnderWay(turn) && now.folder !== 'free')) return null;
    // Until Atlas has looked for its agents, the tool is taken to be the turn's own.
    return conversationDoorOf(now.runs, turn, conversation.route === 'checking' ? turn.keepKey : conversation.dockProps.keepKey);
  };
  return {
    kept,
    agent: conversation.route === 'agent' ? conversation.runtime?.label ?? null : null,
    checking: rootPath !== null && conversation.route === 'checking',
    folder,
    leftCommand,
    turnOf: (row) => turns.get(keyOf(row)) ?? null,
    draftOf: (row) => drafts[keyOf(row)] ?? '',
    refusedOf: (row) => (refused?.key === keyOf(row) ? refused.why : null),
    onDraft: (row, text) => {
      setRefused(null);
      changeDrafts((held) => ({ ...held, [keyOf(row)]: text }));
    },
    onEnterField: ({ slug, statement }) => onInHand({ rootPath, question: { slug, statement } }),
    onDiscard: (row) => {
      onInHand(null);
      changeDrafts((held) => ({ ...held, [keyOf(row)]: '' }));
    },
    onRestore: (row, text) =>
      // Words typed for it since the discard stay, after the restored ones.
      changeDrafts((held) => ({ ...held, [keyOf(row)]: [text, held[keyOf(row)] ?? ''].filter((words) => words.trim() !== '').join('\n\n') })),
    onMove: (from, to) => {
      onInHand(null);
      changeDrafts((held) => ({ ...held, [keyOf(from)]: '', [keyOf(to)]: held[keyOf(from)] ?? '' }));
    },
    onSend: (row) => {
      onInHand(null);
      void send(row);
    },
    onMoveOn: (row) => {
      const turn = turns.get(keyOf(row));
      if (turn && !isUnderWay(turn)) movedOn.current.set(turn.key, turn.startedAt);
    },
    onCancel: (turn) => answerTurns.cancel(turn.key),
    onStop: (turn) => answerTurns.stop(turn.key),
    onUndo: (turn) => void answerTurns.undo(turn.key),
    onOpenDocument: (row) => {
      const section = answerSectionOf(row.document, turns.get(keyOf(row))?.passage ?? null);
      open(docsVaultAddress({ slug: row.slug, hash: section && headingAnchorSlug(section), via: OPENED_FROM_NEEDS_YOU }));
    },
    onDone: (row) => {
      onInHand(null);
      const turn = answerTurns.read().get(keyOf(row));
      if (turn && canLetGo(turn)) forgetAnswer(turn.key);
    },
    conversationDoorOf: (row) => {
      if (doorOf(row, { turns, folder, runs }) === null) return null;
      return () => {
        // Read again where the turns run: another can begin between this draw and the press.
        const current = folderAnswersOf(answerTurns.read(), rootPath).turns;
        const door = doorOf(row, { turns: current, folder: folderForAnswers(folderAgents(rootPath), current), runs: workRuns.read().runs });
        if (door === null) return;
        answerTurns.showConversation(keyOf(row));
        workRuns.openTurnDoor(door);
        // A question gone from its document has no line for Unverified to stand on.
        open(row.left ? DESTINATION_ADDRESS.unverified : forYouRowAddress(row));
      };
    },
    onConnect: () => open(AGENTS_CHAT_ADDRESS),
  };
}
