import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useDelayedVisible } from '@/shared/lib/render-timing/use-presence';

/**
 * Why a server that needs a token cannot be switched on yet: the keychain is being asked, or has
 * not answered in time. An answer that comes before a person would notice draws no line.
 */
export function KeychainWait({ isLate, testId }: { isLate: boolean; testId: string }) {
  const t = useTranslations('connectors');
  const isNoticed = useDelayedVisible(true);
  if (!isLate && !isNoticed) return null;
  return (
    <p
      role="status"
      data-testid={testId}
      className={cn(
        'mt-2 break-keep text-label leading-prose',
        isLate ? 'text-[color:var(--color-status-warning)]' : 'text-[color:var(--color-text-tertiary)]',
      )}
    >
      {isLate ? t('keychainLate') : t('keychainAsked')}
    </p>
  );
}
