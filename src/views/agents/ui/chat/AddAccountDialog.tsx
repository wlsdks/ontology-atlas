import { useTranslations } from 'use-intl';

import { useAccountSearch, useAccountWords, type AccountState } from '@/features/agent-accounts';
import { cn } from '@/shared/lib/cn';
import { displayFolderPath } from '@/shared/lib/vault-folder/display-folder-path';
import { Button } from '@/shared/ui';
import { TextPress } from '@/shared/ui/controls/text-press';

import { AgentDialog } from './AgentDialogs';
import { CommandLine } from './CommandLine';

/** The command that signs in to a new account, and the accounts already signed in on this computer, each a press away from the list. */
export function AddAccountDialog({ open, accounts, nowMs, onAdded, onClose }: {
  open: boolean;
  accounts: readonly AccountState[];
  nowMs: number;
  /** The account that is on the list now; the dialog is to close, as its name is typed there. */
  onAdded: (id: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations('agents.accounts.add');
  const words = useAccountWords(nowMs);
  const search = useAccountSearch({
    open,
    listed: accounts.map((account) => account.folder),
    onAdded,
  });
  const { found, looking, adding, refusal } = search;
  return (
    <AgentDialog open={open} title={t('title', { agent: 'Claude' })} testId="agents-add" onClose={onClose} className="pt-5.5 pb-3.5">
      <div className="text-body leading-body break-keep text-[color:var(--color-text-secondary)]">
        <h3 className={cn(HEADING, 'mt-4.5')}>{t('newSignIn')}</h3>
        <p className="mt-1 mb-3">{t('runThere')}</p>
        <CommandLine command={`CLAUDE_CONFIG_DIR=~/${search.nextFolder} claude`} />

        <h3 className={cn(HEADING, 'mt-6.5 mb-2')}>{t('found', { count: found.length })}</h3>
        <ul>
          {found.map((account) => {
            const folder = displayFolderPath(account.folder);
            return (
              <li key={account.id} data-testid="agents-found-account" className={cn('flex min-w-0 items-center gap-4 py-3', RULE)}>
                <div className="min-w-0 flex-1">
                  <p title={account.isAnotherApps ? folder : undefined} className="truncate text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{account.address ?? folder}</p>
                  <p className="mt-0.5">
                    {account.isAnotherApps ? t('elsewhereWhat') : <>{t('ownWhat')} {account.address === null ? null : <Folder className="ml-1.5">{folder}</Folder>}</>}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="xs"
                  aria-label={t('useName', { address: account.address ?? account.folder })}
                  data-testid="agents-add-found"
                  busy={adding !== null}
                  onClick={() => search.add(account.id)}
                >
                  {t('use')}
                </Button>
              </li>
            );
          })}
        </ul>
        <p role="status" className={cn((looking || found.length === 0) && cn('py-3', RULE))}>{looking ? t('looking') : found.length === 0 ? t('none') : null}</p>
        {refusal ? (
          <p role="alert" data-testid="agents-add-refused" className="pb-3 text-[color:var(--color-status-warning)]">
            {words.refusal(refusal.why, accounts, 'Claude')} {refusal.folder === null ? null : <Folder>{displayFolderPath(refusal.folder)}</Folder>}
          </p>
        ) : null}

        <div className={cn('mt-1 flex min-h-12 items-center justify-between gap-6 pt-2', RULE)}>
          <TextPress data-testid="agents-add-choose-folder" busy={adding !== null} onClick={() => search.chooseFolder(t('chooseFolder'))}>{t('chooseFolder')}</TextPress>
          <p className="text-[color:var(--color-text-tertiary)]">{t('promise')}</p>
        </div>
      </div>
    </AgentDialog>
  );
}

const HEADING = 'text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';
const RULE = 'border-t border-[color:var(--color-border-soft)]';

function Folder({ className, children }: { className?: string; children: string }) {
  return <span className={cn('font-mono text-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]', className)}>{children}</span>;
}
