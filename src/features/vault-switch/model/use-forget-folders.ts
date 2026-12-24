import { useCallback } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { FoldersNotForgotten, type LocalVaultActions } from '@/entities/vault-session';
import { useToast } from '@/shared/ui';

type ForgetFolders = (target: LocalFsHandleRecord | readonly LocalFsHandleRecord[]) => Promise<'forgotten' | 'refused'>;

/** Takes folders off the list for any screen, and names in a toast those that stayed on it or whose permission Atlas could not find. */
export function useForgetFolders(forgetRecent: LocalVaultActions['forgetRecent']): ForgetFolders {
  const t = useTranslations('vaultSwitch');
  const format = useFormatter();
  const toast = useToast();
  return useCallback(
    async (target) => {
      try {
        await forgetRecent(target);
        return 'forgotten';
      } catch (error) {
        const { onNewerList, others, permissionNotFound } =
          error instanceof FoldersNotForgotten ? error : { onNewerList: [], others: ([] as LocalFsHandleRecord[]).concat(target), permissionNotFound: [] };
        const names = (records: readonly LocalFsHandleRecord[]) => format.list(records.map((record) => record.name), { type: 'conjunction' });
        if (onNewerList.length > 0) toast.show(t('forgetNewer', { name: names(onNewerList) }), 'warning');
        if (others.length > 0) toast.show(t('forgetFailed', { name: names(others) }), 'warning');
        if (permissionNotFound.length > 0) toast.show(t('forgetPermissionNotFound', { name: names(permissionNotFound) }), 'warning');
        return onNewerList.length + others.length > 0 ? 'refused' : 'forgotten';
      }
    },
    [forgetRecent, format, t, toast],
  );
}
