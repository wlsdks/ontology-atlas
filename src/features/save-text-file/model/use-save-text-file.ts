import { useCallback } from 'react';
import { useTranslations } from 'use-intl';

import { saveTextFile, type TextFile } from '@/shared/lib/desktop-shell/tauri-save-text-file';
import { useToast } from '@/shared/ui';

/** Saves a text where the person says and tells what happened; a cancelled panel tells nothing. */
export function useSaveTextFile(): (file: TextFile) => Promise<void> {
  const t = useTranslations('saveTextFile');
  const toast = useToast();
  return useCallback(
    async (file) => {
      try {
        const name = await saveTextFile(t('panelTitle'), file);
        if (name !== null) toast.show(t('saved', { name }));
      } catch {
        toast.show(t('failed'), 'error');
      }
    },
    [t, toast],
  );
}
