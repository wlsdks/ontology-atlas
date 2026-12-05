import { useCallback, useRef } from 'react';
import { useTranslations } from 'use-intl';

import { useLocalVaultActions, useLocalVaultState } from '@/entities/vault-session';
import { refreshOrganizationShapeFile } from '@/shared/lib/vault-folder/organization-template';
import { useToast } from '@/shared/ui';

/**
 * The one step every request that hands an agent `organization/_template.md` takes before it is
 * sent (read the sources, have them corrected, find measures): the folder's shape file is made the
 * app's text. Opening or reading a folder never calls it. It answers whether the request may go:
 * false after a write that failed, which the toast says in the folder's write-failure words, and
 * while an earlier press is still refreshing, so a second press sends nothing.
 */
export function useOrganizationShapeRefresh(): () => Promise<boolean> {
  const t = useTranslations('organization');
  const toast = useToast();
  const { handle } = useLocalVaultState('handle');
  const { markSelfWrite, unmarkSelfWrite } = useLocalVaultActions();
  const refreshingRef = useRef(false);
  return useCallback(async () => {
    if (!handle || refreshingRef.current) return false;
    refreshingRef.current = true;
    try {
      await refreshOrganizationShapeFile(handle, { beforeWrite: markSelfWrite, afterFailure: unmarkSelfWrite });
      return true;
    } catch {
      toast.show(t('errors.failed'), 'error');
      return false;
    } finally {
      refreshingRef.current = false;
    }
  }, [handle, markSelfWrite, t, toast, unmarkSelfWrite]);
}
