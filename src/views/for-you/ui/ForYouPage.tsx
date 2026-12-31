import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useLocale, useTranslations } from 'use-intl';

import { useDataSourceMode, useLocalVaultState } from '@/entities/vault-session';
import { cutOffActs } from '@/shared/lib/acts/tauri-cut-off-acts';
import { chatWaits } from '@/shared/lib/agent-chat/chat-waits';
import { OpenVaultCta } from '@/features/docs-vault-local';
import { seatAsker } from '@/features/workarounds-fix';
import type { AppAddress } from '@/shared/lib/navigation/app-address';
import { openWorktreeInWork } from '@/shared/lib/navigation/session-arrival';
import { useCommittedSearchText } from '@/shared/lib/navigation/use-committed-address';
import { readForYouRows } from '@/shared/lib/vault-folder/native-vault/tauri-for-you';
import { pickTauriSourceDirectory } from '@/shared/lib/vault-folder/native-vault/tauri-project-source';
import { useToast } from '@/shared/ui';

import { forYouRowAddress } from '../model/for-you-row-address';
import type { InHand } from '../model/answered-rows';
import { asksQuestion, forYouRowKey, type ForYouCutOffRow, type ForYouRow } from '../model/for-you-row';
import { useAnswers } from '../model/use-answers';
import { useShownWork } from '../model/use-shown-work';
import { useLatestPress } from '../model/use-latest-press';
import { useForYouSources, vaultRowsOf, type ForYouSourceReads } from '../model/use-for-you-sources';
import { ForYouView, type ForYouState } from './ForYouView';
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
    case 'autoPull':
      return reads.pulls?.some(({ branch, folders }) => branch === row.need.branch && folders.some((folder) => row.need.folders.includes(folder))) ?? false;
    case 'cutOff':
      return reads.cutOff.status === 'ready' && reads.cutOff.rows.some(({ id, n }) => id === row.cutOff.id && n === row.cutOff.n);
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

/** What waits for the person in the open folder, each row opening where it is decided. */
export function ForYouPage() {
  const t = useTranslations('forYou');
  const locale = useLocale();
  const toast = useToast();
  const navigate = useNavigate({ from: '/$locale' });
  const mode = useDataSourceMode();
  const vault = useLocalVaultState('handle', 'status');
  const tCodeFolder = useTranslations('codeFolder');
  const [settledAt, setSettledAt] = useState(0);
  const [grants, setGrants] = useState(0);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [inHand, setInHand] = useState<InHand | null>(null);
  const { reads, rootPath, agentsFolder, turns } = useForYouSources(settledAt, inHand, grants);
  const chooseCodeFolder = () => void pickTauriSourceDirectory(tCodeFolder('pickerTitle')).then((picked) => picked && setGrants((before) => before + 1));
  const nowMs = useNow();

  const latest = useRef({ reads, rootPath, agentsFolder });
  useEffect(() => {
    latest.current = { reads, rootPath, agentsFolder };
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
          const { rootPath: openFolder, agentsFolder: repository } = latest.current;
          if (row.kind === 'session' && row.task === null && openFolder !== null && repository !== null) return openWorktreeInWork({ worktree: row.worktreeId }, { repository, openFolder });
          if (row.kind === 'ask') seatAsker(row.door, null);
          void navigate(forYouRowAddress(row));
        },
      );
    },
    [locale, navigate, press, t, toast],
  );
  const onDismiss = useCallback(
    (row: ForYouCutOffRow) => {
      cutOffActs.dismiss(row.cutOff).catch((error: unknown) => {
        reportWebviewError('unhandledrejection', error);
        toast.show(t('cutOff.notDismissed'), 'error');
      });
    },
    [t, toast],
  );
  const open = useCallback((address: AppAddress) => void navigate(address), [navigate]);
  const answers = useAnswers({
    rootPath,
    turns,
    selectedKey,
    open,
    onGone: () => {
      toast.show(t('gone'), 'info');
      setSettledAt(Date.now());
    },
    onInHand: setInHand,
  });
  useShownWork(selectedKey, turns);
  // The map's panel names the concept whose question it opens. Once its row stands open the name leaves
  // the address, so coming back finds the row the person moved to.
  const concept = useCommittedSearchText('concept');
  const onSelect = useCallback(
    (row: { key: string; index: number }) => {
      lastSelection = { rootPath, ...row };
      setSelectedKey(row.key);
      setInHand((was) => (was && asksQuestion(row.key, was.question) ? was : null));
      if (concept !== undefined) void navigate({ to: '/$locale/for-you/', replace: true });
    },
    [concept, navigate, rootPath],
  );

  const loading = mode === 'local' && (vault.status === 'opening' || vault.status === 'loading');
  const state: ForYouState = loading ? 'reading' : mode === 'no-folder' ? 'no-folder' : reads.vault.status === 'pending' && rootPath ? 'reading' : 'ready';
  const askedRow = concept === undefined || reads.vault.status !== 'ready' ? undefined : reads.vault.rows.find((row) => row.slug === concept);
  const initialKey = askedRow ? { key: forYouRowKey(askedRow), index: 0, toAnswer: true } : lastSelection && lastSelection.rootPath === rootPath ? { key: lastSelection.key, index: lastSelection.index } : null;

  return (
    <ForYouView
      state={state}
      reads={reads}
      nowMs={nowMs}
      folderName={vault.handle?.name ?? null}
      onOpen={onOpen}
      onDismiss={onDismiss}
      respond={chatWaits.respond}
      answers={answers}
      initialKey={initialKey}
      onSelect={onSelect}
      onChooseCodeFolder={chooseCodeFolder}
      openFolder={<OpenVaultCta testId="for-you-open-vault" />}
    />
  );
}
