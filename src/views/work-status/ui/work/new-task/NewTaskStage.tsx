import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

/** A new task: the question, the box, and under it what others have changed there and not committed. */
export function NewTaskStage({ box, changed }: { box: ReactNode; changed: ReactNode }) {
  const t = useTranslations('workStatus.startWork');
  return (
    // From the top and not the middle, so the box stands where it is as files arrive or its options open.
    <section aria-label={t('new')} data-testid="work-new-task" className="min-h-0 min-w-0 flex-1 overflow-y-auto px-6 pb-6 pt-[clamp(3rem,15vh,10rem)]">
      <div className="mx-auto max-w-180">
        <h3 className="break-keep pb-5 text-display leading-display font-[var(--font-weight-emphasis)] tracking-title text-[color:var(--color-text-primary)]">{t('ask')}</h3>
        {box}
        {changed}
      </div>
    </section>
  );
}
