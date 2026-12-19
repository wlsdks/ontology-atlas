import { useEffect, useState } from 'react';
import {
  searchVaultIndex,
  vaultIndexPreference,
  type VaultIndexHit,
  type VaultIndexStatus,
} from './tauri-vault-index';
import { useVaultIndexStatus } from './use-vault-index-status';

const QUERY_SETTLE_MS = 120;
/** While the first build runs, an open query asks again every this many newly indexed files. */
const BUILD_STEP_FILES = 2000;

interface Answer {
  query: string;
  hits: VaultIndexHit[];
}

/**
 * The one way a screen searches inside documents: the installed app's index, asked again when the
 * query settles, as the first build grows, and after each pass that indexed an edit. On the web, with
 * no folder, or when `enabled` is false, `hits` is undefined and `status` null; callers then match
 * titles, summaries and tags only. `settling` is true until the index answers or refuses the query as
 * typed, so a caller does not say nothing matches before it has been asked.
 */
export function useVaultIndexHits({
  rootPath,
  query,
  limit,
  enabled = true,
}: {
  rootPath: string | null;
  query: string;
  limit: number;
  enabled?: boolean;
}): { hits: VaultIndexHit[] | undefined; answeredQuery: string | null; status: VaultIndexStatus | null; settling: boolean } {
  const indexSwitch = vaultIndexPreference.use();
  const active = enabled && rootPath !== null;
  const { status, changes, show: showStatus } = useVaultIndexStatus(rootPath, active);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [settledQuery, setSettledQuery] = useState<string | null>(null);
  const building = status?.state === 'building' || status?.state === 'absent';
  const buildStep = building ? Math.floor((status?.indexed ?? 0) / BUILD_STEP_FILES) : -1;
  const trimmed = query.trim();

  useEffect(() => {
    if (!active || rootPath === null || trimmed === '') return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void searchVaultIndex(rootPath, trimmed, limit).then(
        (next) => {
          if (cancelled) return;
          setSettledQuery(trimmed);
          if (next === null) return;
          showStatus(next.status);
          setAnswer({ query: trimmed, hits: next.hits });
        },
        () => {
          if (cancelled) return;
          // The index did not answer this query: the hits of the one before are not its answer.
          setSettledQuery(trimmed);
          setAnswer(null);
        },
      );
    }, QUERY_SETTLE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [active, rootPath, trimmed, limit, buildStep, changes, indexSwitch, showStatus]);

  // The previous answer stays while the next query settles, so lists do not flicker.
  const shown = active && trimmed !== '' ? answer : null;
  return { hits: shown?.hits, answeredQuery: shown?.query ?? null, status, settling: active && trimmed !== '' && settledQuery !== trimmed };
}
