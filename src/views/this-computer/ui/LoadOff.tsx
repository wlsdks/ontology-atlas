import { useTranslations } from 'use-intl';

import { writeLoadRead } from '@/shared/lib/preferences/work-status-preferences';
import { Button } from '@/shared/ui';

/** The person has the reading of this computer switched off. */
export function LoadOff() {
  const t = useTranslations('workStatus');
  return (
    <div data-testid="computer-off" className="px-8 pt-5 text-body leading-body">
      <p className="text-title leading-title font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('load.off')}</p>
      <p className="mt-1.5 text-[color:var(--color-text-secondary)]">{t('reads.load.caption')}</p>
      <Button size="md" variant="primary" className="mt-4" onClick={() => writeLoadRead(true)}>{t('reads.turnOn')}</Button>
    </div>
  );
}
