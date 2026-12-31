import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';

import { PUT_BACK_WITHIN_MS, type RemovedTask } from '../../model/work/off-the-list';
import { Stem, type StemPlace } from './list/Stem';
import { useSecondsSince } from './use-seconds-since';

export interface TakenOffRowProps {
  stem?: StemPlace;
  name: string;
  atMs: number;
  /** How it was deleted; `null` where it only left the list. */
  removed: RemovedTask | null;
  /** Nothing puts it back any more. */
  isGoing: boolean;
  onPutBack: () => void;
}

/** Where a task stood that was deleted or taken off the list, for as long as it can be put back. */
export function TakenOffRow({ stem, name, atMs, removed, isGoing, onPutBack }: TakenOffRowProps) {
  const t = useTranslations('workStatus.startWork');
  const ofRemoval = useTranslations('workStatus.removal');
  const left = Math.max(1, PUT_BACK_WITHIN_MS / 1000 - useSecondsSince(atMs));
  return (
    <li data-testid="work-taken-off" className={cn('group/row relative flex min-h-13 min-w-0 items-center py-1.75 pr-1.25', stem ? 'mx-1' : 'mx-2', stem === 'worktree' ? 'pl-16' : 'pl-9')}>
      {stem ? <Stem place={stem} /> : null}
      <span role="status" className="min-w-0 flex-1">
        <span className="block truncate text-body leading-body text-[color:var(--color-text-secondary)]">{name}</span>
        <span className="mt-0.5 block truncate pr-23.5 text-label leading-label text-[color:var(--color-text-tertiary)]">{removed === null ? t('takenOff') : isGoing ? ofRemoval('removing') : t(removed.leavesBranch ? 'removedBranchKept' : 'removed')}</span>
      </span>
      {isGoing ? null : <Button size="xs" variant="outline" data-testid="work-put-back" className="absolute bottom-0.75 right-1.25 h-6 px-2 gap-1.5 text-label leading-label" onClick={onPutBack}>
        {t('putBack')}
        <span aria-hidden className="min-w-6 text-right font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{t('putBackFor', { seconds: left })}</span>
      </Button>}
    </li>
  );
}
