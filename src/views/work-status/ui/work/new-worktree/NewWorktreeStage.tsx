import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

/** The page of the form. It hangs from a fixed line, so the field stands where it is while the form grows. */
export function NewWorktreeStage({ children, testId, isWide = false }: { children: ReactNode; testId: string; /** What stands under the form takes two columns. */ isWide?: boolean }) {
  const t = useTranslations('workStatus.startWork');
  return (
    <section aria-label={t('new')} data-testid={testId} className={cn('min-h-0 min-w-0 flex-1 overflow-y-auto pb-6', isWide ? 'pt-8' : 'pt-11 [@media(max-height:47rem)]:pt-7')}>
      <div className={cn('mx-auto px-8', isWide ? 'max-w-295' : 'max-w-206')}>{children}</div>
    </section>
  );
}
