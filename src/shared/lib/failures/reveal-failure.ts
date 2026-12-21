import { useCallback } from 'react';
import { useTranslations } from 'use-intl';

import { fileManager } from '../desktop-shell/file-manager';
import { parseNativeError } from '../desktop-shell/native-error';
import type { FailureLookup } from './failure-code';
import { useFailureLookup } from './use-failure-sentence';

type LibraryTranslator = (key: 'sources.revealFailed' | 'start.fileManagerName', values: Record<string, string>) => string;

/**
 * The toast of a Show in Finder that failed: the sentence of the code it failed with (every reveal
 * command answers `reveal-failed`), else the file manager's own line. No guess from the OS's
 * words: a moved file is a reveal that failed, not a folder to open again. Never the path or the
 * code; those go to the console.
 */
export function revealFailureSentence(error: unknown, lookup: FailureLookup, t: LibraryTranslator): string {
  const code = parseNativeError(error).code;
  const known = code === null ? undefined : lookup(code);
  return known ?? t('sources.revealFailed', { fileManagerName: t('start.fileManagerName', { fileManager: fileManager() }) });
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
