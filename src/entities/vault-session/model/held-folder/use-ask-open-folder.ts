import { useCallback } from 'react';

import { codedFailure, failureCodeOf } from '@/shared/lib/failures/failure-code';
import type { OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { useOpenFolderManifest } from '../vault-provider/use-open-folder-manifest';
import { heldFolderOf } from './held-open';

/** How long a press waits for the page to take a revision Rust already holds; it takes one in milliseconds. */
const CATCH_UP_MS = 2_000;
const CATCH_UP_STEP_MS = 25;

/** Asks Rust about the open folder at its newest revision. */
export type AskOpenFolder = <Value>(ask: (at: OpenVaultIdentity) => Promise<Value>) => Promise<Value>;

/**
 * One question asked on a press rather than drawn. Asked at a revision a save has just passed, it is
 * asked again once the page holds the next one; any other refusal is the caller's. Rejects with
 * `no-runtime` while no folder is held.
 */
export function useAskOpenFolder(): AskOpenFolder {
  const latest = useLatestRef(heldFolderOf(useOpenFolderManifest())?.identity ?? null);
  return useCallback(
    async (ask) => {
      const until = Date.now() + CATCH_UP_MS;
      for (;;) {
        const at = latest.current;
        if (at === null) throw codedFailure('no-runtime');
        try {
          return await ask(at);
        } catch (error) {
          if (failureCodeOf(error) !== 'stale-revision') throw error;
          while (latest.current === at) {
            if (Date.now() >= until) throw error;
            await new Promise((resolve) => setTimeout(resolve, CATCH_UP_STEP_MS));
          }
        }
      }
    },
    [latest],
  );
}
