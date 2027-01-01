import { holdWords } from '@/shared/lib/navigation/kept-words';

import { NO_NOTES, type TaskNotes } from '../../../model/work/line-notes';

/** By task, what was written on the lines of its changed files, in this page's memory alone; quitting asks first. */
function createTaskNotes() {
  let byTask: ReadonlyMap<string, TaskNotes> = new Map();
  const listeners = new Set<() => void>();
  const of = (task: string): TaskNotes => byTask.get(task) ?? NO_NOTES;
  const put = (task: string, notes: TaskNotes) => {
    const next = new Map(byTask);
    const holds = notes.notes.length > 0 || notes.writing !== null;
    if (holds) next.set(task, notes);
    else next.delete(task);
    byTask = next;
    holdWords(`line-notes:${task}`, notes.notes.length > 0 || (notes.writing?.words.trim() ?? '') !== '');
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
    forget: (task: string) => put(task, NO_NOTES),
  };
}

export const taskNotes = createTaskNotes();
