import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

type Named = Pick<StartedTask, 'id' | 'session' | 'otherConversation'>;

/** After a restart of Atlas a task goes by the id of its first conversation, so it is kept by each of them. */
const namesOf = ({ id, session, otherConversation }: Named): string[] => [...new Set([id, session, ...(otherConversation ? [otherConversation.session] : [])])];

export const isKeptInList = (kept: readonly string[], task: Named): boolean => namesOf(task).some((name) => kept.includes(name));

export const withKept = (kept: readonly string[], task: Named, stays: boolean): readonly string[] => {
  const names = namesOf(task);
  return [...kept.filter((name) => !names.includes(name)), ...(stays ? names : [])];
};

/** Without those of tasks that are gone; the same list where none is. */
export function ofTasksThere(kept: readonly string[], tasks: readonly Named[]): readonly string[] {
  const there = new Set(tasks.flatMap(namesOf));
  return kept.every((name) => there.has(name)) ? kept : kept.filter((name) => there.has(name));
}
