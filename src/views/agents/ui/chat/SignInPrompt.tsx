import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { ChatAgentEntry } from '../../model/chat-agents';
import { AccountRow } from './AccountRow';
import { LargeAgent } from './agent-parts';

/** An agent nobody is signed in to and that has no list of accounts: the command that signs in stands where its figures would. */
export function SignInPrompt({ entry, state, checking = null, command, says, press, menu, answer, chatReason, hidden, ...data }: {
  entry: ChatAgentEntry;
  state: string;
  checking?: string | null;
  command: string;
  says: string;
  press?: ReactNode;
  menu?: ReactNode;
  answer?: ReactNode;
  chatReason?: string;
  hidden: boolean;
  [data: `data-${string}`]: string;
}) {
  const t = useTranslations('agents.accounts');
  return (
    <LargeAgent entry={entry} {...data} hidden={hidden} unlit presses={press}>
      {answer}
      <AccountRow
        id={entry.id}
        name={t('computer')}
        checking={checking}
        says={{ needs: state, text: <span data-testid="agents-chat-state" data-chat-reason={chatReason}>{says}</span>, command }}
        menu={menu}
      />
    </LargeAgent>
  );
}
