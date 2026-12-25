import { useTranslations } from 'use-intl';

import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import { Button } from '@/shared/ui';

/** Long enough to read the line and to change one's mind. */
const PUT_BACK_WITHIN_MS = 10_000;

/** Where a task stood that was taken off the list, while it can be put back. */
export function TakenOffRow({ atMs, isFolderThere, onPutBack, onGone }: { atMs: number; isFolderThere: boolean; onPutBack: () => void; onGone: () => void }) {
  const t = useTranslations('workStatus.startWork');
  useTimeout(onGone, { at: atMs + PUT_BACK_WITHIN_MS });
  return (
    <li role="status" data-testid="work-taken-off" className="mx-2 mb-1.5 rounded-panel px-3 py-2.5 text-body leading-body text-[color:var(--color-text-secondary)]">
      <p>{t(isFolderThere ? 'takenOff' : 'takenOffAlone')}</p>
      <Button size="xs" variant="outline" data-testid="work-put-back" className="mt-2" onClick={onPutBack}>{t('putBack')}</Button>
    </li>
  );
}
