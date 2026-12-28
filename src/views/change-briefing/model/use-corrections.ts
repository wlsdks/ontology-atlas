import { useMemo, useState, useSyncExternalStore } from 'react';
import { useLocale } from 'use-intl';

import { ownDraftKey, useAnswerDrafts } from '@/features/question-answer';
import { answerTurns, followDraft, useFolderAgents, useLeftCommand, useUnverifiedConversation, type AnswerSendResult, type AnswerTurn } from '@/widgets/agent-talk-panel';
import type { RecheckRow } from './recheck';

/** Each question a correction was sent for, by its turn, as it was listed: the corrected document may leave the list with its Undo. */
const sentRows = new Map<string, RecheckRow>();
const NO_ROWS: readonly RecheckRow[] = [];

const correctionKey = (rootPath: string | null, slug: string) => ownDraftKey('correction', rootPath, slug);
const isOver = ({ phase }: AnswerTurn) => phase === 'settled' || phase === 'undone';
const useTurns = () => useSyncExternalStore(answerTurns.subscribe, answerTurns.read, answerTurns.read);

/** The rows of this folder whose correction runs or stands with its result, which stay listed until the person is done with it. */
export function useCorrectedRows(rootPath: string | null): readonly RecheckRow[] {
  const turns = useTurns();
  return useMemo(() => {
    const rows = [...turns.values()].flatMap((turn) => (turn.subject === 'correction' && turn.rootPath === rootPath ? sentRows.get(turn.key) ?? [] : []));
    return rows.length === 0 ? NO_ROWS : rows;
  }, [rootPath, turns]);
}

/** What stands of a correction to `slug`: its turn, whether words are typed for it, and whether the agent is still at it, so the document moves. */
export function useCorrectionOf(rootPath: string | null, slug: string | null): { turn: AnswerTurn | null; isBegun: boolean; isRunning: boolean } {
  const turns = useTurns();
  const [drafts] = useAnswerDrafts();
  const key = correctionKey(rootPath, slug ?? '');
  const turn = turns.get(key) ?? null;
  return { turn, isBegun: turn !== null || (drafts[key] ?? '').trim() !== '', isRunning: turn !== null && !isOver(turn) };
}

export type CorrectionRefusal = Exclude<AnswerSendResult, 'sent' | 'gone'>;

/**
 * The person's correction of one description, sent through the same conversation and the same guards
 * as an answer on Needs you. The agent writes the document and never a review mark: Still right stays
 * the person's own press.
 */
export function useCorrection({ rootPath, row, slug, cited }: { rootPath: string | null; row: RecheckRow; slug: string; cited: readonly string[] }) {
  const locale = useLocale();
  const key = correctionKey(rootPath, slug);
  const conversation = useUnverifiedConversation(rootPath);
  const [drafts, changeDrafts] = useAnswerDrafts();
  const draft = drafts[key] ?? '';
  const folder = useFolderAgents(rootPath);
  const leftCommand = useLeftCommand(rootPath, conversation.dockProps.keepKey, draft.trim() !== '');
  const { turn } = useCorrectionOf(rootPath, slug);
  const [refused, setRefused] = useState<CorrectionRefusal | null>(null);
  return {
    agent: conversation.route === 'agent' ? conversation.runtime?.label ?? null : null,
    checking: rootPath !== null && conversation.route === 'checking',
    folder,
    leftCommand,
    turn,
    draft,
    refused,
    onDraft: (text: string) => {
      setRefused(null);
      changeDrafts((held) => ({ ...held, [key]: text }));
    },
    onSend: async () => {
      setRefused(null);
      // Before the turn begins, which lists its row by it.
      sentRows.set(key, row);
      const result = await answerTurns.send({ conversation, slug, statement: row.name, typed: draft, locale, from: 'review', subject: 'correction', cited });
      if (result === 'sent') followDraft(key, changeDrafts);
      else {
        if (!answerTurns.read().has(key)) sentRows.delete(key);
        setRefused(result === 'gone' ? 'unread' : result);
      }
    },
    onStop: () => (turn?.phase === 'connecting' ? answerTurns.cancel(key) : answerTurns.stop(key)),
    onUndo: () => void answerTurns.undo(key),
    /** Lets go of the result, and with it of a row the list no longer holds. */
    onDone: () => {
      if (!turn || !isOver(turn) || turn.undo === 'running') return;
      answerTurns.forget(key);
      sentRows.delete(key);
    },
  };
}
