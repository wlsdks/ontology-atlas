import { useTranslations } from 'use-intl';

import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';

import { Stem, type StemPlace } from './list/Stem';

/** Long enough to read the line and to change one's mind. */
const PUT_BACK_WITHIN_MS = 10_000;

/** Where a task stood that was taken off the list, while it can be put back. */
export function TakenOffRow({ stem, atMs, isFolderThere, onPutBack, onGone }: { stem?: StemPlace; atMs: number; isFolderThere: boolean; onPutBack: () => void; onGone: () => void }) {
  const t = useTranslations('workStatus.startWork');
  useTimeout(onGone, { at: atMs + PUT_BACK_WITHIN_MS });
  return (
    <li role="status" data-testid="work-taken-off" className={cn('group/row relative py-2.5 pr-4 text-body leading-body text-[color:var(--color-text-secondary)]', stem ? 'mx-1 pl-16' : 'pl-4')}>
      {stem ? <Stem place={stem} /> : null}
      <p>{t(isFolderThere ? 'takenOff' : 'takenOffAlone')}</p>
      <Button size="xs" variant="outline" data-testid="work-put-back" className="mt-2" onClick={onPutBack}>{t('putBack')}</Button>
    </li>
  );
}
