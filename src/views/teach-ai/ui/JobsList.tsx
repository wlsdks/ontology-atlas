import { useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { ROW, RowList } from '@/shared/ui/controls/row-list';
import { Input } from '@/shared/ui/fields/input';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { JobWork } from '../model/job-work';
import { TERTIARY } from './teach-parts';

/** With more jobs than this, a field narrows them. */
const FIND_FROM = 13;
const folded = (name: string) => name.normalize('NFC').toLowerCase();

export function JobsList({ works, open, onOpen }: { works: readonly JobWork[]; open: string | null; onOpen: (id: string) => void }) {
  const t = useTranslations('teachAi');
  const [find, setFind] = useState('');
  const found = works.filter((work) => folded(work.name).includes(folded(find.trim())));
  return (
    <nav aria-label={t('jobs.label')} className="flex min-w-0 flex-col gap-2" data-testid="teach-jobs">
      {works.length >= FIND_FROM ? <Input aria-label={t('jobs.find')} placeholder={t('jobs.find')} value={find} onChange={(event) => setFind(event.target.value)} /> : null}
      <RowList label={t('jobs.label')}>
        {found.map((work) => {
          const isOpen = work.id === open;
          return (
            <li key={work.id}>
              <button type="button" data-row aria-current={isOpen ? 'page' : undefined} title={work.name} onClick={() => onOpen(work.id)} className={cn(ROW, 'min-h-8 py-1.5', isOpen && 'bg-[color:var(--color-overlay-2)]')}>
                <span className={cn('line-clamp-2 break-words text-body leading-body', isOpen ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>{work.name}</span>
              </button>
            </li>
          );
        })}
      </RowList>
    </nav>
  );
}

/** Files among the jobs that do not read as one: their jobs are missing from the list. */
export function JobsNotRead({ paths }: { paths: readonly string[] }) {
  const t = useTranslations('teachAi');
  if (paths.length === 0) return null;
  return (
    <p title={paths.join('\n')} data-testid="teach-not-read" className={cn(TERTIARY, 'flex min-w-0 items-center gap-1.5')}>
      <TriangleAlert size={ICON_SIZE.sm} aria-hidden className="flex-none text-[color:var(--color-status-warning)]" />
      {t('jobs.notRead', { count: paths.length })}
    </p>
  );
}
