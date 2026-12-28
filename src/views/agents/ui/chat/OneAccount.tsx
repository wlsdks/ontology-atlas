import type { ComponentProps, ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { AccountState, AgentAccounts } from '@/features/agent-accounts';

import { useKeptRowFocus } from '../../lib/use-kept-row-focus';
import type { ChatAgentEntry } from '../../model/chat-agents';
import { CheckingWord, SaysText, TerminalMark } from './AccountRow';
import { LargeAgent } from './agent-parts';
import { NameField, useAccountFacts } from './ClaudeAccounts';
import { Asking } from './detail-parts';
import { RowMenu } from './RowMenu';

/** The agent and its only account in one block, as high as the prompt of a signed-out one, while there are no figures to draw. */
export function OneAccount({ entry, accounts, account, line, press, removals, isRemoving, naming, onName, answer, hidden, ...data }: {
  entry: ChatAgentEntry;
  accounts: AgentAccounts;
  /** Null while the list is read. */
  account: AccountState | null;
  /** What the chat waits for, before what the account's usage says. */
  line: ReactNode;
  press: ReactNode;
  removals: ComponentProps<typeof RowMenu>['items'];
  isRemoving: boolean;
  /** The account whose name is typed. */
  naming: string | null;
  onName: (id: string | null) => void;
  answer: ReactNode;
  hidden: boolean;
  [data: `data-${string}`]: string;
}) {
  const t = useTranslations('agents');
  const factsOf = useAccountFacts(accounts);
  const keptFocus = useKeptRowFocus<HTMLElement>('data-account');
  const facts = account && factsOf(account);
  const text = line ?? facts?.note ?? facts?.noFigures ?? null;
  const says = facts?.says ?? (text === null ? null : { text });
  const items = [...(facts?.checkItem ?? []), ...(account ? [{ label: t('accounts.rename'), testId: 'agents-account-rename', onChoose: () => onName(account.id) }] : []), ...removals.map((removal, index) => ({ ...removal, apart: index === 0 && facts !== null && !facts.isGone }))];
  return (
    <LargeAgent
      entry={entry}
      {...data}
      {...(account ? { 'data-account': account.id } : null)}
      hidden={hidden}
      head={keptFocus}
      line={
        <div className="relative flex min-h-5 items-center gap-2">
          {account && naming === account.id ? (
            <div className="relative top-0.5 h-5 w-60 min-w-24 shrink-[9999]"><NameField accounts={accounts} account={account} onDone={() => onName(null)} /></div>
          ) : account?.name ? <span title={account.name} className="max-w-60 shrink-[9999] truncate text-[color:var(--color-text-primary)]">{account.name}</span> : null}
          {facts === null ? <Asking>{t('board.chat.checking')}</Asking> : facts.address === null ? null : <span title={facts.address} data-testid="agents-account-address" className="truncate">{facts.address}</span>}
          {facts?.mark ? <TerminalMark>{facts.mark}</TerminalMark> : null}
          <CheckingWord>{facts?.checking ?? null}</CheckingWord>
          <span role="status" className="sr-only">{facts?.checking}</span>
        </div>
      }
      presses={<>{press}{items.length > 0 ? <RowMenu label={t('accounts.menu', { name: facts?.name ?? entry.label })} testId="agents-account-menu" items={items} disabled={isRemoving} /> : null}</>}
    >
      <div data-testid="agents-chat-state" className="flex min-h-12 min-w-0 items-center justify-between gap-x-6 gap-y-2 @max-[54rem]/page:flex-wrap">
        {says ? <SaysText needs={says.needs} text={says.text} /> : null}
        {says?.press}
      </div>
      {facts?.refused ? <p role="alert" data-testid="agents-account-refused" className="text-body leading-body break-keep text-[color:var(--color-status-warning)]">{facts.refused}</p> : null}
      {answer}
    </LargeAgent>
  );
}
