import { useTranslations } from 'use-intl';

import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { folderName } from '@/shared/lib/work-status/work-tracks';

import { FolderPath } from '../ask/FolderPath';

/** Over every terminal of a task, where several projects are open: the project it works in, the copy it changes, and the project's folder. */
export function ProjectLine({ task, project }: { task: StartedTask; project: string }) {
  const t = useTranslations('workStatus.startWork');
  return (
    <div data-testid="work-project-line" className="flex h-8 flex-none items-center gap-2.5 border-b border-[color:var(--color-divider)] px-4.5 text-label leading-label text-[color:var(--color-text-secondary)]">
      <span className="max-w-1/2 flex-none truncate text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{project}</span>
      <span title={task.folder} className="min-w-0 truncate">{t('workingCopy', { name: folderName(task.folder) })}</span>
      <FolderPath path={task.repository} className="shrink" />
    </div>
  );
}
