import { useTranslations } from 'use-intl';

/** `/today`: what might break, what is owed and what arrived in an organization folder. */
export function TodayPage() {
  const t = useTranslations('organization');
  return (
    <main id="main" tabIndex={-1} data-testid="today" className="flex min-h-0 min-w-0 flex-1 flex-col bg-[color:var(--color-canvas)] text-[color:var(--color-text-primary)]">
      <h1>{t('today.title')}</h1>
    </main>
  );
}
