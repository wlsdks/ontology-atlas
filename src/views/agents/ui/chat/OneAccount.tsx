import type { ComponentProps, ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { AccountState, AgentAccounts } from '@/features/agent-accounts';

import type { ChatAgentEntry } from '../../model/chat-agents';
import { CheckingWord, SaysText } from './AccountRow';
import { LargeAgent } from './agent-parts';
import { useAccountFacts } from './ClaudeAccounts';
import { Asking } from './detail-parts';
import { RowMenu } from './RowMenu';

/** The agent and its only account in one block, as high as the prompt of a signed-out one, while there are no figures to draw. */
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
    <LargeAgent
      entry={entry}
      {...data}
      {...(account ? { 'data-account': account.id } : null)}
      hidden={hidden}
      line={
        <span className="relative block min-h-5">
          {facts === null ? <Asking>{t('board.chat.checking')}</Asking> : facts.address === null ? null : <span title={facts.address} data-testid="agents-account-address" className="block truncate">{facts.address}</span>}
          <CheckingWord >{facts?.checking ?? null}</CheckingWord>
          <span role="status" className="sr-only">{facts?.checking}</span>
        </span>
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
