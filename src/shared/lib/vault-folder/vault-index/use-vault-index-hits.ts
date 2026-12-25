import { useCallback, useEffect, useState } from 'react';
import { vaultIndexPreference } from '@/shared/lib/preferences/vault-index-preference';
import { searchVaultIndex, type VaultIndexHit, type VaultIndexState, type VaultIndexStatus } from './tauri-vault-index';
import type { TextSearch } from './text-search';
import { useVaultIndexStatus } from './use-vault-index-status';
import { afterRest } from '@/shared/lib/scheduling/delays';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';

const QUERY_SETTLE_MS = 120;
/** While the first build runs, an open query asks again every this many newly indexed files. */
const BUILD_STEP_FILES = 2000;

interface Settled {
  query: string;
  /** The state the index answered in; `null` when it refused. */
  index: VaultIndexState | null;
}

const NOT_ASKED: TextSearch = { kind: 'not-asked' };
const ASKING: TextSearch = { kind: 'asking' };
const REFUSED: TextSearch = { kind: 'refused' };

/**
 * The one way a screen searches inside documents: the installed app's index, asked again when the
 * query settles, as the first build grows, and after each pass that indexed an edit. On the web, with
 * no folder, or when `enabled` is false, `hits` is undefined and `status` null; callers then match
 * titles, summaries and tags only. `text` says what became of the query as typed, and `askAgain`
 * sends it once more.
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
}): { hits: VaultIndexHit[] | undefined; status: VaultIndexStatus | null; text: TextSearch; askAgain: () => void } {
  const indexSwitch = vaultIndexPreference.use();
  const active = enabled && rootPath !== null;
  const { read, changes, show: showStatus } = useVaultIndexStatus(rootPath, active);
  const status = read.kind === 'read' ? read.status : null;
  const [hits, setHits] = useState<VaultIndexHit[] | undefined>(undefined);
  const [settled, setSettled] = useState<Settled | null>(null);
  const [attempt, setAttempt] = useState(0);
  const building = status?.state === 'building' || status?.state === 'absent';
  const buildStep = building ? Math.floor((status?.indexed ?? 0) / BUILD_STEP_FILES) : -1;
  const trimmed = query.trim();

  useEffect(() => {
    if (!active || rootPath === null || trimmed === '') return;
    let cancelled = false;
    const timer = afterRest(async () => {
      // A refused search found nothing out: the hits of the query before it go too.
      const next = await searchVaultIndex(rootPath, trimmed, limit).catch((error: unknown) => {
        reportWebviewError('unhandledrejection', error);
        return null;
      });
      if (cancelled) return;
      setHits(next?.hits);
      setSettled({ query: trimmed, index: next?.status?.state ?? null });
      if (next) showStatus(next.status);
    }, QUERY_SETTLE_MS);
    return () => {
      cancelled = true;
      timer();
    };
  }, [active, rootPath, trimmed, limit, buildStep, changes, indexSwitch, attempt, showStatus]);

  const askAgain = useCallback(() => {
    setSettled(null);
    setAttempt((previous) => previous + 1);
  }, []);

  if (!active || trimmed === '') return { hits: undefined, status, text: NOT_ASKED, askAgain };
  // The previous answer's hits stay while the next query settles, so lists do not flicker.
  if (settled?.query !== trimmed) return { hits, status, text: ASKING, askAgain };
  return { hits, status, text: settled.index === null ? REFUSED : { kind: 'answered', index: settled.index }, askAgain };
}
