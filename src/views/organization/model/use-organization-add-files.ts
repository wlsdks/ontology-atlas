import { useCallback, useState } from 'react';
import { useTranslations } from 'use-intl';

import { addSources, summarizeAddSources, useSourceImportFeedback } from '@/features/library';
import { useToast } from '@/shared/ui';

/**
 * The Wiki's Add files on this screen: the same picker and copy into `sources/`, said in the
 * Wiki's words, then the folder is read again so the stage counts the sources waiting in place.
 */
export function useOrganizationAddFiles(rootPath: string | null, readNow: () => Promise<unknown>) {
  const tLibrary = useTranslations('library');
  const toast = useToast();
  const { state: feedback, begin } = useSourceImportFeedback(rootPath);
  const [busy, setBusy] = useState(false);

  const addFiles = useCallback(() => {
    if (!rootPath || busy) return;
    const progress = begin();
    setBusy(true);
    void addSources({ vaultRootPath: rootPath, dialogTitle: tLibrary('sources.addTooltip'), onImportStart: progress.importing })
      .then(async (outcome) => {
        if (outcome.cancelled) {
          progress.finish(outcome);
          return;
        }
        const { added, duplicate, failed } = summarizeAddSources(outcome);
        if (added > 0) toast.show(tLibrary('sources.added', { count: added }), 'success');
        if (duplicate > 0) {
          const first = outcome.results.find((row) => row.status === 'duplicate');
          toast.show(tLibrary('sources.duplicate', { count: duplicate, path: first?.relativePath ?? '' }), 'info');
        }
        if (failed > 0) toast.show(tLibrary('sources.failed', { count: failed }), 'error');
        await readNow();
        progress.finish(outcome);
      })
      .catch((error: unknown) => {
        progress.fail();
        toast.show(tLibrary('sources.failedReason', { reason: error instanceof Error ? error.message : String(error) }), 'error');
      })
      .finally(() => setBusy(false));
  }, [begin, busy, readNow, rootPath, tLibrary, toast]);

  return { addFiles, feedback, busy };
}
