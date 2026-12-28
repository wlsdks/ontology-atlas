import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

/** The page that is the form alone. It hangs from a fixed line, so the field stands where it is while the form grows. */
export function NewWorktreeStage({ children, testId }: { children: ReactNode; testId: string }) {
  const t = useTranslations('workStatus.startWork');
  return (
    <section aria-label={t('new')} data-testid={testId} className="min-h-0 min-w-0 flex-1 overflow-y-auto pb-6 pt-[calc(clamp(3rem,18vh,12.5rem)-1.75rem)]">
      <div className="mx-auto max-w-194">{children}</div>
    </section>
  );
}
