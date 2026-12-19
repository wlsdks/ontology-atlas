import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useLocale, useTranslations } from 'use-intl';

import { docsVaultAddress } from '@/entities/docs-vault';
import { useDataSourceMode, useLocalVaultState, useOpenFolderManifest } from '@/entities/vault-session';
import { chatWaits } from '@/features/agent-attention';
import { OpenVaultCta } from '@/features/docs-vault-local';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { deriveDisplayTitle } from '@/shared/lib/concept-display/derive-display-title';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';
import { withSearch, type AppAddress } from '@/shared/lib/navigation/app-address';
import { readForYouRows } from '@/shared/lib/vault-folder/native-vault/tauri-for-you';
import { useToast } from '@/shared/ui';

import { forYouRowKey, type ForYouRow } from '../model/for-you-row';
import { useForYouSources, vaultRowsOf, type ForYouSourceReads } from '../model/use-for-you-sources';
import { ForYouView, type ForYouState } from './ForYouView';

/** How often the ages move while the page is open. */
const AGE_TICK_MS = 30_000;

/** Where the person last stood on the page, so coming back from a decision selects the row after it. */
let lastSelection: { rootPath: string | null; key: string; index: number } | null = null;

/** The screen where a row is decided, already pointed at it where that screen takes an address. */
export function forYouRowAddress(row: ForYouRow): AppAddress {
  switch (row.kind) {
    case 'ask':
      return row.door;
    case 'session':
      return DESTINATION_ADDRESS.workStatus;
    case 'kept':
      return docsVaultAddress({ slug: row.slug });
    case 'question':
      return DESTINATION_ADDRESS.unknowns;
    case 'harness':
      return withSearch(DESTINATION_ADDRESS.architecture, { view: 'improve' });
  }
}

/** Whether the row still waits by the latest reads; a document's row is read again, since another writer may have settled it. */
async function stillWaits(row: ForYouRow, reads: ForYouSourceReads, rootPath: string | null): Promise<boolean> {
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
      const fresh = await readForYouRows(rootPath).catch(() => null);
      // A read that fails says nothing about the row, so the press goes on.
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

/** What waits for the person in the open folder, each row opening where it is decided. */
export function ForYouPage() {
  const t = useTranslations('forYou');
  const locale = useLocale();
  const toast = useToast();
  const navigate = useNavigate({ from: '/$locale' });
  const mode = useDataSourceMode();
  const vault = useLocalVaultState('handle', 'status');
  const docs = useOpenFolderManifest().docs;
  const [settledAt, setSettledAt] = useState(0);
  const sources = useForYouSources(settledAt);
  const { rootPath, ...reads } = sources;
  const nowMs = useNow();

  const titles = useMemo(
    () => new Map(docs.map((doc) => [doc.slug, resolveLocaleDisplayName(doc.frontmatter, locale, deriveDisplayTitle(doc.frontmatter, doc.title))])),
    [docs, locale],
  );
  const conceptTitle = useCallback((slug: string) => titles.get(slug) ?? slug.split('/').at(-1) ?? slug, [titles]);

  const latest = useRef({ reads, rootPath });
  useEffect(() => {
    latest.current = { reads, rootPath };
  });
  const onOpen = useCallback(
    (row: ForYouRow) => {
      void stillWaits(row, latest.current.reads, latest.current.rootPath).then((waits) => {
        if (!waits) {
          toast.show(t('gone'), 'info');
          setSettledAt(Date.now());
          return;
        }
        void navigate(forYouRowAddress(row));
      });
    },
    [navigate, t, toast],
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
    <ForYouView
      state={state}
      reads={reads}
      nowMs={nowMs}
      folderName={vault.handle?.name ?? null}
      conceptTitle={conceptTitle}
      onOpen={onOpen}
      initialKey={initialKey}
      onSelect={onSelect}
      openFolder={<OpenVaultCta testId="for-you-open-vault" />}
    />
  );
}
