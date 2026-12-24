import { useTranslations } from 'use-intl';

import { PageHeaderBar } from '@/shared/ui';

/** `/teach`: where a person teaches the AI a job in an organization folder. */
export function TeachPage() {
  const t = useTranslations('navRail');
  return (
    <div className="atlas-scroll-quiet relative flex min-h-0 flex-1 overflow-y-auto bg-[color:var(--color-canvas)]">
      <main id="main" tabIndex={-1} data-testid="teach" className="flex min-h-full min-w-0 flex-1 flex-col self-start text-[color:var(--color-text-primary)]">
        <PageHeaderBar frame="page" title={t('teach')} />
      </main>
    </div>
  );
}
