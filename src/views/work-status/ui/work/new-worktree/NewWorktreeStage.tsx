import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

/** The page of the form. It hangs from a fixed line, so the field stands where it is while the form grows. */
export function NewWorktreeStage({ children, testId }: { children: ReactNode; testId: string }) {
  const t = useTranslations('workStatus.startWork');
  return (
    <section aria-label={t('new')} data-testid={testId} className="min-h-0 min-w-0 flex-1 overflow-y-auto pb-6 pt-11 [@media(max-height:47rem)]:pt-7">
      <div className="mx-auto max-w-206 px-8">{children}</div>
    </section>
  );
}
