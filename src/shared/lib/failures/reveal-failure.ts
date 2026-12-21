import { useCallback } from 'react';
import { useTranslations } from 'use-intl';

import { fileManager } from '../desktop-shell/file-manager';
import { failureCopy, type FailureLookup } from './failure-code';
import { useFailureLookup } from './use-failure-sentence';

type LibraryTranslator = (key: 'sources.revealFailed' | 'start.fileManagerName', values: Record<string, string>) => string;

/**
 * The toast of a Show in Finder that failed: the failure's sentence, else the file manager's own
 * line. Never the path or the code; those go to the console.
 */
export function revealFailureSentence(error: unknown, lookup: FailureLookup, t: LibraryTranslator): string {
  const fileManagerName = t('start.fileManagerName', { fileManager: fileManager() });
  return failureCopy(error, t('sources.revealFailed', { fileManagerName }), lookup).sentence;
}

/** What every Show in Finder hands its rejection to; the caller shows the sentence as an error toast. */
export function useRevealFailure(): (error: unknown) => string {
  const lookup = useFailureLookup();
  const t = useTranslations('library');
  return useCallback(
    (error: unknown) => {
      console.error('[reveal] the file manager did not show it', error);
      return revealFailureSentence(error, lookup, t);
    },
    [lookup, t],
  );
}
