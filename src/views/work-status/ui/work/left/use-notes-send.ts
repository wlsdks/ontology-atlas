import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import { talkBoxes } from '@/features/talk-box';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { agentTerminalOf, hasEnded } from '@/widgets/work-monitor';

import { createAskedSteps, isUnderWay } from '../../../model/work/asked-steps';
import { inOrder, isTooLong, type LineNote, messageOf, NO_NOTES, settle, withoutSent } from '../../../model/work/line-notes';
import { taskNotes } from '../file/task-notes';

import { sendToAgent } from './send-to-agent';

/** This page's one list of the notes that were sent, by task; `left` is how many they were. */
export const sentNotes = createAskedSteps<'notes'>(Date.now);

/** By task, the notes that reached its agent another way, as far as Atlas can tell: typed but not entered, sent without an answer, or copied. */
function createMaybeThere() {
  let byTask: Readonly<Record<string, readonly LineNote[]>> = {};
  const listeners = new Set<() => void>();
  return {
    of: (task: string): readonly LineNote[] | undefined => byTask[task],
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    put(task: string, notes: readonly LineNote[] | null) {
      const { [task]: _before, ...others } = byTask;
      byTask = notes === null ? others : { ...others, [task]: notes };
      for (const listener of listeners) listener();
    },
  };
}
export const maybeThere = createMaybeThere();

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
  const maybe = useSyncExternalStore(maybeThere.subscribe, () => maybeThere.of(id));
  const textOf = (of: readonly LineNote[]) => messageOf(of, { intro: t('intro', { count: of.length }), removed: t('removed'), changed: t('changed') });
  const text = notes.length === 0 ? '' : textOf(notes);
  const isUnderTheirWay = sent !== undefined && isUnderWay(sent, { isAtRest: !isAtWork && !isAsked, readAtMs: Infinity, nowMs });
  // Why notes that are gone were not sent says nothing of the next ones.
  const isDone = sent !== undefined && (sent.is === 'sent' ? !isUnderTheirWay : sent.is === 'not-asked' && notes.length === 0);
  useEffect(() => {
    if (isDone) sentNotes.settle(id, null);
  }, [isDone, id]);
  const isEnded = task !== null && (agentTerminalOf(task) === null || hasEnded(task));
  // Of another agent nobody knows when its line takes words, nor whether one that opens again got them.
  // Continue would send the message of the start with them, and so begin all of that.
  const cannotSend = task === null || isElsewhere || task.otherAgent !== null || (isEnded && (!task.canContinue || task.holdsMessage));
  const stands = cannotSend ? ('copy' as const) : isAsked ? ('asked' as const) : isTooLong(text) ? ('too-long' as const) : ('ready' as const);
  const send = () => {
    if (task === null || stands !== 'ready') return;
    taskNotes.change(id, settle);
    const going = inOrder(taskNotes.of(id).notes, paths);
    const message = textOf(going);
    if (going.length === 0 || isTooLong(message)) return;
    void sentNotes.ask(id, 'notes', `${going.length}`, async () => {
      // An agent that leaves without having read them gives them back in the message box.
      const why = await sendToAgent(task, message, (words) => talkBoxes.startWith(id, words, onContinue));
      if (why === 'in-terminal' || why === 'not-told') maybeThere.put(id, going);
      if (why !== null) return why;
      maybeThere.put(id, null);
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
    /** The person took them to the agent themselves. */
    copied: () => maybeThere.put(id, notes),
    /** Lets go of those the agent may have by another way, on the person's word that it does; `null` where there are none. */
    clear: maybe && withoutSent({ notes, writing: null }, maybe).notes.length < notes.length ? () => {
      taskNotes.change(id, (before) => withoutSent(before, maybe));
      maybeThere.put(id, null);
      sentNotes.settle(id, null);
    } : null,
    isSending: sent?.is === 'sending',
    /** How many went, until the turn they were sent in ends. */
    sentCount: sent?.is === 'sent' && isUnderTheirWay ? Number(sent.left) : null,
    trouble: sent?.is === 'not-asked' ? sent.why : null,
  };
}

export type NotesSend = ReturnType<typeof useNotesSend>;
