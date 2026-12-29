import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useLocale } from 'use-intl';

import { lookAtGitAgain } from '@/shared/lib/open-vault/git-look';
import { ownDraftKey, useAnswerDrafts } from '@/features/question-answer';
import { useIsFolderShown } from '@/features/vault-ontology';
import { useWorkRunSnapshot, workRuns } from '@/features/work-run';
import { answerTurns, conversationDoorOf, followDraft, useFolderAgents, useLeftCommand, useUnverifiedConversation, type AnswerSendResult, type AnswerTurn } from '@/widgets/agent-talk-panel';
import type { RecheckRow } from './recheck';

/** Each question a correction was sent for, by its turn, as it was listed: the corrected document may leave the list with its Undo. */
const sentRows = new Map<string, RecheckRow>();
const NO_ROWS: readonly RecheckRow[] = [];

const correctionKey = (rootPath: string | null, slug: string) => ownDraftKey('correction', rootPath, slug);
const isOver = ({ phase }: AnswerTurn) => phase === 'settled' || phase === 'undone';
const COME_TO: ReadonlySet<AnswerTurn['outcome']> = new Set(['written', 'partly', 'lost', null]);
/** A correction on its way, or in the document with its result to read. Any other ending leaves the words in the field and the row to its own list. */
export const isStanding = (turn: AnswerTurn) => !isOver(turn) || (turn.phase === 'settled' && COME_TO.has(turn.outcome));
const useTurns = () => useSyncExternalStore(answerTurns.subscribe, answerTurns.read, answerTurns.read);

/** Lets go of the result of a correction to `slug`, and with it of a row the list no longer holds. One under way, or being undone, stays. */
export function forgetCorrection(rootPath: string | null, slug: string): void {
  const key = correctionKey(rootPath, slug);
  const turn = answerTurns.read().get(key);
  if (!turn || !isOver(turn) || turn.undo === 'running') return;
  answerTurns.forget(key);
  sentRows.delete(key);
}

/** The rows of this folder whose correction runs or stands with its result, which stay listed until the person is done with it. */
export function useCorrectedRows(rootPath: string | null): readonly RecheckRow[] {
  const turns = useTurns();
  // What a correction leaves is uncommitted, which Still right must know of before it is pressed.
  const ended = [...turns.values()].filter((turn) => turn.subject === 'correction' && turn.rootPath === rootPath && isOver(turn)).map(({ key, phase, startedAt }) => `${key}:${phase}:${startedAt}`).join();
  useEffect(() => {
    if (ended !== '') lookAtGitAgain();
  }, [ended]);
  return useMemo(() => {
    const rows = [...turns.values()].flatMap((turn) => (turn.subject === 'correction' && turn.rootPath === rootPath && isStanding(turn) ? sentRows.get(turn.key) ?? [] : []));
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

/** The documents of this folder an agent is correcting now, which no press may call still true meanwhile. */
export function useRunningCorrections(rootPath: string | null): ReadonlySet<string> {
  const turns = useTurns();
  return useMemo(() => new Set([...turns.values()].filter((turn) => turn.subject === 'correction' && turn.rootPath === rootPath && !isOver(turn)).map(({ slug }) => slug)), [rootPath, turns]);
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
  const { runs } = useWorkRunSnapshot();
  // Opening a conversation beside one that works or waits in the folder would end that one.
  const conversationDoor = turn && isOver(turn) && folder === 'free' ? conversationDoorOf(runs, turn, conversation.route === 'checking' ? turn.keepKey : conversation.dockProps.keepKey) : null;
  const [refused, setRefused] = useState<CorrectionRefusal | null>(null);
  const isFolderShown = useIsFolderShown(rootPath);
  return {
    isFolderShown,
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
      // While another folder opens the row is still the old one's, and the agent would write in the new one.
      if (!isFolderShown) return;
      setRefused(null);
      // Before the turn begins, which lists its row by it.
      sentRows.set(key, row);
      const result = await answerTurns.send({ conversation, slug, statement: row.name, typed: draft, locale, from: 'review', subject: 'correction', cited });
      if (result === 'sent') followDraft(key, changeDrafts);
      else {
        const standing = answerTurns.read().get(key);
        if (!standing) sentRows.delete(key);
        // Pressed twice: the first press is at work, and nothing was refused.
        if (standing && !isOver(standing)) return;
        setRefused(result === 'gone' ? 'unread' : result);
      }
    },
    onStop: () => (turn?.phase === 'connecting' ? answerTurns.cancel(key) : answerTurns.stop(key)),
    onUndo: () => void answerTurns.undo(key),
    /** Shows the turn's conversation in the dock of Unverified, where the caller's link goes; `null` when it cannot be opened. */
    onSeeConversation: conversationDoor && (() => {
      answerTurns.showConversation(key);
      workRuns.openTurnDoor(conversationDoor);
    }),
    onDone: () => forgetCorrection(rootPath, slug),
  };
}
