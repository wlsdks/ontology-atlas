import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { useAccountSearch, useAccountWords, type AccountState } from '@/features/agent-accounts';
import { displayFolderPath } from '@/shared/lib/vault-folder/display-folder-path';
import { TextPress } from '@/shared/ui/controls/text-press';

import { useKeptRowFocus } from '../../lib/use-kept-row-focus';
import { AgentDialog } from './AgentDialogs';
import { CommandLine } from './CommandLine';

/** The Claude accounts already signed in on this computer, each a press away from the list. */
export function AddAccountDialog({ open, accounts, nowMs, onAdded, onClose }: {
  open: boolean;
  accounts: readonly AccountState[];
  nowMs: number;
  onAdded: () => void;
  onClose: () => void;
}) {
  const t = useTranslations('agents.accounts.add');
  const words = useAccountWords(nowMs);
  const search = useAccountSearch({
    open,
    listed: accounts.map((account) => account.folder),
    onAdded: (added) => {
      onAdded();
      if (!search.looking && search.found.every((account) => account.id === added)) onClose();
    },
  });
  const { found, looking, adding, refusal } = search;
  const keptFocus = useKeptRowFocus<HTMLDivElement>('data-found');
  return (
    <AgentDialog open={open} title={t('title', { agent: 'Claude' })} testId="agents-add" onClose={onClose}>
      <div {...keptFocus}>
        <div className="mt-4 min-w-0 break-keep text-body leading-body text-[color:var(--color-text-secondary)]">
          <p role="status">{found.length > 0 ? `${t('here')} ${t('hereWhat')}` : t(looking ? 'looking' : 'none')}</p>
          {found.length > 0 ? (
            <ul className="mt-1">
              {found.map((account) => (
                <li key={account.id} data-found={account.id} data-testid="agents-found-account" className="flex min-h-14 min-w-0 items-center gap-6 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">{account.address ?? displayFolderPath(account.folder)}</p>
                    {account.address === null ? null : <Folder>{account.folder}</Folder>}
                    {account.isAnotherApps ? <p className="mt-1">{t('elsewhereWhat')}</p> : null}
                  </div>
                  <TextPress
                    lead
                    aria-label={t('useName', { address: account.address ?? account.folder })}
                    data-testid="agents-add-found"
                    busy={adding !== null}
                    onClick={() => search.add(account.id)}
                  >
                    {t('use')}
                  </TextPress>
                </li>
              ))}
            </ul>
          ) : null}
          {found.length > 0 && looking ? <p className="mt-1 text-[color:var(--color-text-tertiary)]">{t('looking')}</p> : null}
          {refusal ? (
            <p role="alert" data-testid="agents-add-refused" className="mt-2 text-[color:var(--color-status-warning)]">
              {words.refusal(refusal.why, accounts, 'Claude')} {refusal.folder === null ? null : <Folder>{refusal.folder}</Folder>}
            </p>
          ) : null}
        </div>
        <div className="mt-4 grid gap-2 border-t border-[color:var(--color-divider)] pt-4 text-body leading-body break-keep text-[color:var(--color-text-secondary)]">
          <p>{t('signInElsewhere')}</p>
          <CommandLine inRow command={`CLAUDE_CONFIG_DIR=~/${search.nextFolder} claude`} />
        </div>
        <div className="mt-3 flex min-h-12 items-center border-t border-[color:var(--color-divider)] pt-2">
          <TextPress data-testid="agents-add-choose-folder" busy={adding !== null} onClick={() => search.chooseFolder(t('chooseFolder'))}>{t('chooseFolder')}</TextPress>
        </div>
      </div>
    </AgentDialog>
  );
}

function Folder({ children }: { children: string }): ReactNode {
  return <span className="font-mono text-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">{displayFolderPath(children)}</span>;
}
