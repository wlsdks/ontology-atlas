import { useCallback } from 'react';
import { useTranslations } from 'use-intl';

/** The short words every screen shares for the concepts whose cited code could not be compared; Review says why. */
export function useUntoldPhrase(): (count: number) => string {
  const t = useTranslations('topology.hexBoard');
  return useCallback((count) => t('legendUnchecked', { count }), [t]);
}
