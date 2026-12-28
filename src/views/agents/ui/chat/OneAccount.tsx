import type { ComponentProps, ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { AccountState, AgentAccounts } from '@/features/agent-accounts';
import { cn } from '@/shared/lib/cn';

import type { ChatAgentEntry } from '../../model/chat-agents';
import { CheckingWord, SaysText } from './AccountRow';
import { AgentName, COLUMNS, PART } from './agent-parts';
import { useAccountFacts } from './ClaudeAccounts';
import { Asking } from './detail-parts';
import { RowMenu } from './RowMenu';

/** The agent and its only account in one row, as high as the prompt of a signed-out one, while there are no figures to draw. */
export function OneAccount({ entry, accounts, account, line, press, removals, isRemoving, answer, hidden, ...data }: {
  entry: ChatAgentEntry;
  accounts: AgentAccounts;
  /** Null while the list is read. */
  account: AccountState | null;
  /** What the chat waits for, before what the account's usage says. */
  line: ReactNode;
  press: ReactNode;
  removals: ComponentProps<typeof RowMenu>['items'];
  isRemoving: boolean;
  answer: ReactNode;
  hidden: boolean;
  [data: `data-${string}`]: string;
}) {
  const t = useTranslations('agents');
  const factsOf = useAccountFacts(accounts);
  const facts = account && factsOf(account);
  const text = line ?? facts?.note ?? facts?.noFigures ?? null;
  const says = facts?.says ?? (text === null ? null : { text });
  const items = [...(facts?.checkItem ?? []), ...removals.map((removal, index) => ({ ...removal, apart: index === 0 && facts !== null && !facts.isGone }))];
  return (
    <section aria-label={entry.label} {...data} hidden={hidden} className={PART}>
      <div data-testid="agents-account" {...(account ? { 'data-account': account.id } : null)} className={cn(COLUMNS, 'min-h-28 items-center gap-y-2 py-4 @wide/page:py-0')}>
        <div className="relative min-w-0 @max-[54rem]/page:col-span-2">
          <AgentName entry={entry} size="large">
            {facts === null ? <Asking>{t('board.chat.checking')}</Asking> : facts.address === null ? null : <span title={facts.address} data-testid="agents-account-address" className="block truncate">{facts.address}</span>}
          </AgentName>
          <CheckingWord under="left-14">{facts?.checking ?? null}</CheckingWord>
          <span role="status" className="sr-only">{facts?.checking}</span>
        </div>
        <div data-testid="agents-chat-state" className={cn('col-span-2 flex min-w-0 items-center justify-between gap-x-6 gap-y-2 @wide/page:contents', says?.press !== undefined && 'flex-wrap')}>
          {says ? <SaysText needs={says.needs} text={says.text} className={says.press === undefined ? undefined : '@max-wide/page:basis-full'} /> : <span />}
          <div className={cn('flex items-center justify-between gap-6 @wide/page:col-span-2', says?.press === undefined ? 'shrink-0' : 'grow')}>
            {says?.press ?? <span />}
            <div className="flex shrink-0 items-center gap-4">
              {press}
              {items.length > 0 ? <RowMenu label={t('accounts.menu', { name: facts?.name ?? entry.label })} testId="agents-account-menu" items={items} disabled={isRemoving} /> : null}
            </div>
          </div>
        </div>
      </div>
      {facts?.refused ? <p role="alert" data-testid="agents-account-refused" className="pb-4 text-body leading-body break-keep text-[color:var(--color-status-warning)]">{facts.refused}</p> : null}
      {answer}
    </section>
  );
}
