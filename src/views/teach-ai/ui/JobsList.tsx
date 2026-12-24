import { useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { ROW, RowList } from '@/shared/ui/controls/row-list';
import { Input } from '@/shared/ui/fields/input';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { MADE_UP_CASES, progressOf, type JobWork } from '../model/job-work';
import { TERTIARY } from './teach-parts';

/** With more jobs than this, a field narrows them. */
const FIND_FROM = 13;
const folded = (name: string) => name.normalize('NFC').toLowerCase();

export function JobsList({ works, open, begun, isBegunOpen, onOpen, onOpenBegun }: {
  works: readonly JobWork[];
  open: string | null;
  /** The words of a job that has no name yet, while its first run goes. */
  begun: string | null;
  isBegunOpen: boolean;
  onOpen: (id: string) => void;
  onOpenBegun: () => void;
}) {
  const t = useTranslations('teachAi');
  const [find, setFind] = useState('');
  const found = works.filter((work) => folded(work.name).includes(folded(find.trim())));
  return (
    <nav aria-label={t('jobs.label')} className="flex min-w-0 flex-col gap-2" data-testid="teach-jobs">
      {works.length >= FIND_FROM ? <Input aria-label={t('jobs.find')} placeholder={t('jobs.find')} value={find} onChange={(event) => setFind(event.target.value)} /> : null}
      <RowList label={t('jobs.label')}>
        {begun !== null ? <JobRow name={begun} isOpen={isBegunOpen} run={{ done: 0, of: MADE_UP_CASES }} onOpen={onOpenBegun} /> : null}
        {found.map((work) => <JobRow key={work.id} name={work.name} isOpen={work.id === open} run={progressOf(work)} onOpen={() => onOpen(work.id)} />)}
      </RowList>
    </nav>
  );
}

/** A job and, while it works out of sight, how many of its cases are done: figures that stand still when a run hangs. */
function JobRow({ name, isOpen, run, onOpen }: { name: string; isOpen: boolean; run: { done: number; of: number } | null; onOpen: () => void }) {
  const t = useTranslations('teachAi');
  const atWork = isOpen ? null : run;
  return (
    <li>
      <button
        type="button"
        data-row
        aria-current={isOpen ? 'page' : undefined}
        aria-label={atWork ? t('jobs.atWork', { job: name, ...atWork }) : undefined}
        title={name}
        onClick={onOpen}
        className={cn(ROW, 'min-h-8 py-1.5', isOpen && 'bg-[color:var(--color-overlay-2)]')}
      >
        <span className="flex min-w-0 items-baseline justify-between gap-2">
          <span className={cn('line-clamp-2 min-w-0 flex-1 break-words text-left text-body leading-body', isOpen ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>{name}</span>
          {atWork ? <span className={cn(TERTIARY, 'flex-none tabular-nums')}>{t('jobs.progress', atWork)}</span> : null}
        </span>
      </button>
    </li>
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
