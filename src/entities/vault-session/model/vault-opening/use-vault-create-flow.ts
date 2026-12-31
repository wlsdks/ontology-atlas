import { useCallback, useState } from 'react';
import { failureCodeOf } from '@/shared/lib/failures/failure-code';
import type { StarterShape } from '@/shared/lib/vault-folder/folder-contents';
import type { VaultOpenOptions, VaultOpenResult } from '../local-vault/vault-starter';

export interface VaultCreateFlowVault {
  status: string;
  open: (options?: VaultOpenOptions) => Promise<VaultOpenResult>;
}

/**
 * Reports after the folder opened. The installed app unmounts the pressing screen as the open
 * begins, so a swapped-away host passes these and speaks through a toast; a host that stays
 * mounted (the INDEX starter card) omits them and reads `actionError`.
 */
export interface CreationReport {
  starterFailed?: (error: unknown) => void;
  /** The folder held documents, so it opened as it was and nothing was written. */
  leftAsItWas?: () => void;
}

/**
 * Creates a new vault: one `open({ starter })` call, because a second step waiting for a later
 * render never runs on the installed app (see `CreationReport`). The session seeds an empty folder
 * and leaves one with documents untouched. `starterLocale` keeps every entry path in the
 * screen's language.
 */
export function useVaultCreateFlow(
  vault: VaultCreateFlowVault,
  starterLocale: string,
  report: CreationReport = {},
) {
  const [creating, setCreating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const { starterFailed, leftAsItWas } = report;

  const handleCreate = useCallback(async (chosen: StarterShape | null = null) => {
    setActionError(null);
    setCreating(true);
    try {
      const result = await vault.open({ starter: { locale: starterLocale, shape: chosen ?? undefined } });
      // A cancel or a failed read is the session's to say (its own error state).
      if (!result.opened) return;
      if (result.starterError !== null) {
        /*
         * A failure code, not a sentence: `''` means nothing more specific; anything else is looked
         * up in `failures`.
         */
        if (starterFailed) starterFailed(result.starterError);
        else setActionError(failureCodeOf(result.starterError) ?? '');
      } else if (result.starterWritten === 0) leftAsItWas?.();
    } finally {
      setCreating(false);
    }
  }, [vault, starterLocale, starterFailed, leftAsItWas]);

  return {
    handleCreate,
    scaffolding: creating && vault.status === 'loading',
    actionError,
    setActionError,
  };
}
