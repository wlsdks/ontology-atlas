import { useTranslations } from 'use-intl';

import { PageHeaderBar } from '@/shared/ui';

/** `/measures`: for each goal of an organization folder, whether its number has moved. */
export function MeasuresPage() {
  const t = useTranslations('organization');
  return (
    <main id="main" tabIndex={-1} data-testid="measures" className="flex min-h-0 min-w-0 flex-1 flex-col bg-[color:var(--color-canvas)] text-[color:var(--color-text-primary)]">
      <PageHeaderBar frame="page" title={t('measures.title')} />
    </main>
  );
}
