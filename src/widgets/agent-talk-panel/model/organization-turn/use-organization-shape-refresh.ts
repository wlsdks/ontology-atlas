import { useCallback } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';
import { ORGANIZATION_TEMPLATE_PATH, refreshOrganizationShapeFile } from '@/shared/lib/vault-folder/organization-template';
import { useToast } from '@/shared/ui';

/**
 * The one step every request that hands an agent `organization/_template.md` takes before it is
 * sent (read the sources, have them corrected, find measures): the folder's shape file is made the
 * app's text. Opening or reading a folder never calls it. A file that held another text is replaced
 * and one quiet toast names it; an absent one is written and a current one left, both unsaid. It
 * answers whether the request may go: false after a write that failed, which the toast says in the
 * folder's write-failure words. A press reaches it only through `useOrganizationRequestPress`.
 */
export function useOrganizationShapeRefresh(): () => Promise<boolean> {
  const t = useTranslations('organization');
  const locale = useLocale();
  const toast = useToast();
  const { handle } = useLocalVaultState('handle');
  return useCallback(async () => {
    if (!handle) return false;
    try {
      if ((await refreshOrganizationShapeFile(handle, locale)) === 'replaced') {
        toast.show(t('shapeFileReplaced', { file: ORGANIZATION_TEMPLATE_PATH }), 'info');
      }
      return true;
    } catch {
      toast.show(t('errors.failed'), 'error');
      return false;
    }
  }, [handle, locale, t, toast]);
}
