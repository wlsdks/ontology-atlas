import { useTranslations } from 'use-intl';

import type { LostLine } from '@/shared/lib/started-work/started-work-link';
import { Button } from '@/shared/ui';

const KINDS = ['damaged', 'writtenByNewerAtlas', 'unreadable'] as const;

/** Tasks of an earlier run that the list cannot show, so that none goes missing without a word. */
export function LostLines({ lost, isKeptOn, onClear }: { lost: readonly LostLine[]; isKeptOn: boolean; onClear: () => void }) {
  const t = useTranslations('workStatus.startWork.lost');
  const kinds = KINDS.map((why) => ({ why, count: lost.filter((line) => line.why === why).length })).filter(({ count }) => count > 0);
  if (kinds.length === 0) return null;
  const canClear = lost.some((line) => line.why === 'damaged' && line.id !== null);
  return (
    <div role="status" data-testid="work-lost" className="mb-2 grid gap-2 rounded-panel bg-[color:var(--color-overlay-2)] px-3 py-2.5 text-body leading-body text-[color:var(--color-text-secondary)]">
      {kinds.map(({ why, count }) => (
        <div key={why} data-lost={why}>
          <p>{t(why, { count })}</p>
          {why === 'damaged' && canClear ? <Button size="xs" variant="outline" data-testid="work-lost-clear" className="mt-2" onClick={onClear}>{t('clear')}</Button> : null}
          {why === 'damaged' && isKeptOn ? <p className="mt-1.5">{t('notCleared')}</p> : null}
        </div>
      ))}
    </div>
  );
}
