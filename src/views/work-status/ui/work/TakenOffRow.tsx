import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';

import { PUT_BACK_WITHIN_MS } from '../../model/work/work-desk';
import { Stem, type StemPlace } from './list/Stem';
import { useSecondsSince } from './use-seconds-since';

export interface TakenOffRowProps {
  stem?: StemPlace;
  name: string;
  atMs: number;
  /** How it was deleted; `null` where it only left the list. */
  removed: { deletesBranch: boolean } | null;
  onPutBack: () => void;
}

/** Where a task stood that was deleted or taken off the list, for as long as it can be put back. */
export function TakenOffRow({ stem, name, atMs, removed, onPutBack }: TakenOffRowProps) {
  const t = useTranslations('workStatus.startWork');
  const left = Math.max(1, PUT_BACK_WITHIN_MS / 1000 - useSecondsSince(atMs));
  return (
    <li data-testid="work-taken-off" className={cn('group/row relative flex min-h-13 items-center gap-2.5 py-1.75 pr-3', stem ? 'mx-1' : 'mx-2', stem === 'worktree' ? 'pl-16' : 'pl-9')}>
      {stem ? <Stem place={stem} /> : null}
      <span role="status" className="min-w-0 flex-1">
        <span className="block truncate text-body leading-body text-[color:var(--color-text-secondary)]">{name}</span>
        <span className="mt-0.5 block truncate text-label leading-label text-[color:var(--color-text-tertiary)]">{t(removed === null ? 'takenOff' : removed.deletesBranch ? 'removed' : 'removedBranchKept')}</span>
      </span>
      <Button size="xs" variant="outline" data-testid="work-put-back" className="flex-none" onClick={onPutBack}>
        {t('putBack')}
        <span aria-hidden className="min-w-6.5 text-right font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{t('putBackFor', { seconds: left })}</span>
      </Button>
    </li>
  );
}
