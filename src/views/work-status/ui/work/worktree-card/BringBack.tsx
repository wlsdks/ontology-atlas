import { useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import { Button } from '@/shared/ui';

import { taskFolders } from '../desk';
import { usePressWords } from './use-press-words';

/** Makes the folder of a task again that a person cleared away, where the task itself is on show. */
export function BringBack({ task }: { task: string }) {
  const t = useTranslations('workStatus.worktreeCard');
  const wordsOf = usePressWords();
  const press = useSyncExternalStore(taskFolders.subscribe, taskFolders.read).get(task);
  const said = wordsOf(press);
  return (
    <>
      <Button size="sm" variant="primary" data-testid="work-bring-back" busy={press?.is === 'bringsBack'} busyLabel={t('bringingBack')} onClick={() => void taskFolders.bringBack(task)}>{t('bringBack')}</Button>
      {said ? <p role="alert" className="text-[color:var(--color-text-primary)]">{said}</p> : null}
    </>
  );
}
