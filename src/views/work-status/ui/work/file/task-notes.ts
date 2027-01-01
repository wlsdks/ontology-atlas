import { keepUnsentWords, unsentPlaces, unsentWords } from '@/shared/lib/agent-chat/unsent-words';
import { parseStoredJson } from '@/shared/lib/preferences/preference-storage/browser-storage';

import { keptNotes, NO_NOTES, type TaskNotes } from '../../../model/work/line-notes';

const placeOf = (task: string) => `line-notes:${task}`;

const holdsWords = ({ notes, writing }: TaskNotes): boolean => notes.length > 0 || (writing?.words.trim() ?? '') !== '';

/** By task, what was written on the lines of its changed files and not sent; it outlives Atlas like the words of the message box. */
function createTaskNotes() {
  const byTask = new Map<string, TaskNotes>();
  const listeners = new Set<() => void>();
  const of = (task: string): TaskNotes => {
    const held = byTask.get(task);
    if (held) return held;
    const notes = keptNotes(parseStoredJson(unsentWords(placeOf(task))));
    byTask.set(task, notes);
    return notes;
  };
  const put = (task: string, notes: TaskNotes) => {
    byTask.set(task, notes);
    keepUnsentWords(placeOf(task), holdsWords(notes) ? JSON.stringify(notes) : '');
    for (const listener of listeners) listener();
  };
  return {
    of,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    change(task: string, act: (before: TaskNotes, newId: () => string) => TaskNotes) {
      const before = of(task);
      const after = act(before, () => crypto.randomUUID());
      if (after !== before) put(task, after);
    },
    holds: (task: string): boolean => holdsWords(of(task)),
    forget: (task: string) => put(task, NO_NOTES),
    /** Lets go of what was written to tasks that are not `listed` any more. */
    forgetBut(listed: ReadonlySet<string>) {
      const start = placeOf('');
      for (const place of unsentPlaces(start)) if (!listed.has(place.slice(start.length))) put(place.slice(start.length), NO_NOTES);
    },
  };
}

export const taskNotes = createTaskNotes();
