import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { agentTerminalOf, hasEnded } from '@/widgets/work-monitor';

import { createAskedSteps, isUnderWay } from '../../../model/work/asked-steps';
import { inOrder, isTooLong, type LineNote, messageOf, NO_NOTES, settle, withoutSent } from '../../../model/work/line-notes';
import { taskNotes } from '../file/task-notes';

import { sendToAgent } from './send-to-agent';

/** This page's one list of the notes that were sent, by task; `left` is how many they were. */
export const sentNotes = createAskedSteps<'notes'>(Date.now);

export interface NotesSendParts {
  task: StartedTask | null;
  /** The task's files in the panel's order. */
  paths: readonly string[];
  isAtWork: boolean;
  isAsked: boolean;
  isElsewhere: boolean;
  onContinue: (words: string) => Promise<string | null>;
  /** The agent has them. */
  onSent: (task: string) => void;
  nowMs: number;
}

/** The notes of a task as the one message they become, whether it can go, and the press that sends it. */
export function useNotesSend({ task, paths, isAtWork, isAsked, isElsewhere, onContinue, onSent, nowMs }: NotesSendParts) {
  const t = useTranslations('workStatus.startWork.notes.message');
  const id = task?.id ?? '';
  const written = useSyncExternalStore(taskNotes.subscribe, () => taskNotes.of(id), () => NO_NOTES);
  // Words in an open field go with the others, so they are counted and shown with them.
  const { notes: held } = useMemo(() => settle(written), [written]);
  const sent = useSyncExternalStore(sentNotes.subscribe, sentNotes.read)[id];
  const notes = inOrder(held, paths);
  const textOf = (of: readonly LineNote[]) => messageOf(of, { intro: t('intro', { count: of.length }), removed: t('removed'), changed: t('changed') });
  const text = notes.length === 0 ? '' : textOf(notes);
  const isUnderTheirWay = sent !== undefined && isUnderWay(sent, { isAtRest: !isAtWork && !isAsked, readAtMs: Infinity, nowMs });
  const isDone = sent?.is === 'sent' && !isUnderTheirWay;
  useEffect(() => {
    if (isDone) sentNotes.settle(id, null);
  }, [isDone, id]);
  const isEnded = task !== null && (agentTerminalOf(task) === null || hasEnded(task));
  // Continue would send the message of the start with them, and so begin all of that.
  const cannotSend = task === null || isElsewhere || (isEnded && (!task.canContinue || task.holdsMessage));
  const stands = cannotSend ? ('copy' as const) : isAsked ? ('asked' as const) : isTooLong(text) ? ('too-long' as const) : ('ready' as const);
  const send = () => {
    if (task === null || stands !== 'ready') return;
    taskNotes.change(id, settle);
    const going = inOrder(taskNotes.of(id).notes, paths);
    const message = textOf(going);
    if (going.length === 0 || isTooLong(message)) return;
    void sentNotes.ask(id, 'notes', `${going.length}`, async () => {
      const why = await sendToAgent(task, message, onContinue);
      if (why !== null) return why;
      taskNotes.change(id, (before) => withoutSent(before, going));
      onSent(id);
      return null;
    });
  };
  return {
    notes,
    text,
    stands,
    send: notes.length > 0 && stands === 'ready' ? send : null,
    isSending: sent?.is === 'sending',
    /** How many went, until the turn they were sent in ends. */
    sentCount: sent?.is === 'sent' && isUnderTheirWay ? Number(sent.left) : null,
    trouble: sent?.is === 'not-asked' ? sent.why : null,
  };
}

export type NotesSend = ReturnType<typeof useNotesSend>;
