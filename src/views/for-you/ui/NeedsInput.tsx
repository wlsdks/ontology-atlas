import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useLocale, useTranslations } from 'use-intl';

import { useDataSourceMode, useLocalVaultState } from '@/entities/vault-session';
import { chatWaits } from '@/features/agent-attention';
import { readForYouRows } from '@/shared/lib/vault-folder/native-vault/tauri-for-you';
import { useToast } from '@/shared/ui';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { pointToRooms } from '@/widgets/work-tracks';

import { forYouRowAddress } from '../model/for-you-row-address';
import { forYouRowKey, type ForYouRow } from '../model/for-you-row';
import { useLatestPress } from '../model/use-latest-press';
import { useForYouSources, vaultRowsOf, type ForYouSourceReads } from '../model/use-for-you-sources';
import { NeedsInputView, type ForYouState } from './NeedsInputView';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';

/** How often the ages move while the page is open. */
const AGE_TICK_MS = 30_000;

/** Where the person last stood on the page, so coming back from a decision selects the row after it. */
let lastSelection: { rootPath: string | null; key: string; index: number } | null = null;

/** Whether the row still waits by the latest reads; a document's row is read again, since another writer may have settled it. */
async function stillWaits(row: ForYouRow, reads: ForYouSourceReads, rootPath: string | null, locale: string): Promise<boolean> {
  const key = forYouRowKey(row);
  switch (row.kind) {
    case 'ask':
      return chatWaits.read().has(row.key);
    case 'session':
      return reads.sessions.status === 'ready' && reads.sessions.rows.some((candidate) => forYouRowKey(candidate) === key);
    case 'harness':
      return reads.harness.status === 'ready' && reads.harness.rows.some((proposal) => proposal.kind === row.proposal.kind);
    case 'kept':
    case 'question': {
      if (!rootPath) return false;
      // A read that fails says nothing about the row, so the press goes on.
      const fresh = await readForYouRows(rootPath, locale).catch((error: unknown) => {
        reportWebviewError('unhandledrejection', error);
        return null;
      });
      return fresh === null || vaultRowsOf(fresh).some((candidate) => forYouRowKey(candidate) === key);
    }
  }
}

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') setNow(Date.now());
    }, AGE_TICK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/** Agents' Needs input group: what waits for the person in the open folder, each row opening where it is decided. */
export function NeedsInput() {
  const t = useTranslations('forYou');
  const locale = useLocale();
  const toast = useToast();
  const navigate = useNavigate({ from: '/$locale' });
  const mode = useDataSourceMode();
  const vault = useLocalVaultState('status');
  const [settledAt, setSettledAt] = useState(0);
  const sources = useForYouSources(settledAt);
  const { rootPath, ...reads } = sources;
  const nowMs = useNow();
  const reduced = usePrefersReducedMotion();

  const latest = useRef({ reads, rootPath });
  useEffect(() => {
    latest.current = { reads, rootPath };
  });
  // A document's row is read again before it opens; a person who left the page or pressed
  // another row meanwhile is not carried to it.
  const press = useLatestPress();
  const onOpen = useCallback(
    (row: ForYouRow) => {
      press(
        () => stillWaits(row, latest.current.reads, latest.current.rootPath, locale),
        (waits) => {
          if (!waits) {
            toast.show(t('gone'), 'info');
            setSettledAt(Date.now());
            return;
          }
          // A waiting session's worktree is drawn under this group, so its row points there in place.
          if (row.kind === 'session') pointToRooms('waiting', reduced);
          else void navigate(forYouRowAddress(row));
        },
      );
    },
    [locale, navigate, press, reduced, t, toast],
  );
  const onSelect = useCallback(
    (selected: { key: string; index: number }) => {
      lastSelection = { rootPath, ...selected };
    },
    [rootPath],
  );

  const loading = mode === 'local' && (vault.status === 'opening' || vault.status === 'loading');
  const state: ForYouState = loading ? 'reading' : mode === 'no-folder' ? 'no-folder' : reads.vault.status === 'pending' && rootPath ? 'reading' : 'ready';
  const initialKey = lastSelection && lastSelection.rootPath === rootPath ? { key: lastSelection.key, index: lastSelection.index } : null;

  return (
    <NeedsInputView state={state} reads={reads} nowMs={nowMs} onOpen={onOpen} initialKey={initialKey} onSelect={onSelect} />
  );
}
