import { useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import { settle } from '../../../model/work/line-notes';
import { taskNotes } from '../file/task-notes';

/** How many notes of a task its agent was not sent yet, in a row's few words; `null` where there are none. */
export function useUnsentNotes(task: string | null): string | null {
  const t = useTranslations('workStatus.startWork.notes');
  const count = useSyncExternalStore(taskNotes.subscribe, () => (task === null ? 0 : settle(taskNotes.of(task)).notes.length), () => 0);
  return count === 0 ? null : t('unsentShort', { count });
}
