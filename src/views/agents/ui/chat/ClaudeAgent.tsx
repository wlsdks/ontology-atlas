import { useId, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { AgentAccounts } from '@/features/agent-accounts';
import {
  KeychainWaitLine,
  RemovedLine,
  RemoveErrorLine,
  RemoveQuestion,
  removesHere,
  RemoveSignInQuestion,
  removesSignInHere,
  useAgentRemoval,
} from '@/features/agent-setup';
import { CLAUDE_CODE_SETUP } from '@/shared/config/agent/claude-code-setup';

import type { ChatAgentEntry } from '../../model/chat-agents';
import { chatInTerminalOf } from '../../model/chat-in-terminal';
import { useListCatchesUp } from '../../model/use-list-catches-up';
import { agentData, LargeAgent, SmallAgent, type AgentView } from './agent-parts';
import { ClaudeAccounts, shownAccounts } from './ClaudeAccounts';
import { Asking, InstallGuideLink, OpenChatPress } from './detail-parts';
import { RowMenu } from './RowMenu';
import { SignInPrompt } from './SignInPrompt';

/**
 * Claude, whose chat runs the person's own Claude Code: Atlas installs and signs in nothing, so the chat goes by the
 * account a new one opens on. What an earlier Atlas installed or signed in goes from its menu. A hook of the board, since the
 * answer to a removal and an open question outlive the change from one size to another.
 */
export function useClaudeAgent({ id, entry, accounts, addPress, naming, onName, hidden, onOpenChat }: {
  id: string;
  entry: ChatAgentEntry | null;
  accounts: AgentAccounts | null;
  /** Null where no account may be added. */
  addPress: ReactNode | null;
  /** The account whose name is typed. */
  naming: string | null;
  onName: (id: string | null) => void;
  hidden: boolean;
  onOpenChat: (runtimeId: string) => void;
}): AgentView | null {
  const t = useTranslations('agents');
  const tSetup = useTranslations('agentSetup');
  const choiceId = useId();
  const rows = shownAccounts(accounts);
  const listed = accounts?.list.is === 'read' ? accounts.list.accounts : [];
  const chat = entry && chatInTerminalOf(listed.find((account) => account.opensNewTasks) ?? null, entry.lane);
  useListCatchesUp(entry, chat === 'open' ? 'in' : chat === 'signedOut' ? 'out' : null);

  const { plan, isRemoving, removed, error, waitsForKeychain, remove } = useAgentRemoval(id);
  const [asking, setAsking] = useState<'setup' | 'signIn' | null>(null);
  if (entry === null || chat === null) return null;

  const removals = [
    ...(removesSignInHere(plan) ? [{ label: tSetup('signOut.action'), testId: 'agent-setup-remove-sign-in', onChoose: () => setAsking('signIn') }] : []),
    ...(removesHere(plan, error) ? [{ label: tSetup('remove.action'), testId: 'agent-setup-remove', onChoose: () => setAsking('setup') }] : []),
  ];
  const menu = removals.length > 0 ? <RowMenu label={t('chat.more', { agent: entry.label })} testId="agents-chat-menu" items={removals} disabled={isRemoving} /> : null;
  const confirmed = (what: 'setup' | 'signIn') => () => {
    setAsking(null);
    remove(what);
  };
  const questions = (
    <>
      <RemoveSignInQuestion open={asking === 'signIn'} onCancel={() => setAsking(null)} onConfirm={confirmed('signIn')} />
      <RemoveQuestion plan={plan} open={asking === 'setup'} onCancel={() => setAsking(null)} onConfirm={confirmed('setup')} />
    </>
  );
  const answer = isRemoving || error || removed ? (
    <div className="grid gap-2 pb-4 text-body leading-body text-[color:var(--color-text-secondary)]">
      {isRemoving ? <p role="status">{tSetup('remove.removing')}</p> : null}
      {waitsForKeychain ? <KeychainWaitLine /> : null}
      {error ? <RemoveErrorLine error={error} /> : null}
      {removed ? <RemovedLine plan={plan} removed={removed} /> : null}
    </div>
  ) : null;
  const data = { ...agentData(entry), 'data-chat-state': chat };
  const press = chat === 'open' || chat === 'unconfirmed' ? (
    <OpenChatPress entry={entry} disabled={isRemoving} onOpenChat={onOpenChat} />
  ) : chat === 'toInstall' ? (
    <InstallGuideLink href={CLAUDE_CODE_SETUP} testId="agents-install-claude" />
  ) : null;
  const checking = <Asking>{t('board.chat.checking')}</Asking>;

  // An account added by hand stays to be seen when the program went.
  const hasRows = accounts !== null && (entry.runtime.cliPath !== null || rows.length > 1);
  if (hasRows) {
    const line = {
      open: null,
      asking: null,
      // The row of the account says how to sign in again.
      signedOut: null,
      unconfirmed: <>{t('chat.unconfirmed')} {t('chat.next.loginUnconfirmed.body')}</>,
      toInstall: t('chat.next.installGuide.body'),
    }[chat];
    const isMany = rows.length > 1;
    return {
      id: entry.id,
      isLarge: true,
      questions,
      view: (
        <LargeAgent
          key={entry.id}
          {...data}
          hidden={hidden}
          entry={entry}
          unlit={chat === 'signedOut'}
          beside={
            <>
              {isMany ? <span id={choiceId} className={line === null ? undefined : 'sr-only'}>{t('accounts.chosenStarts')}</span> : null}
              {line === null ? null : <span data-testid="agents-chat-state">{line}</span>}
            </>
          }
          presses={<>{addPress}{press}{rows.length === 1 || accounts.list.is === 'reading' ? null : menu}</>}
        >
          {answer}
          <ClaudeAccounts accounts={accounts} naming={naming} onName={onName} choiceId={choiceId} removals={removals} isRemoving={isRemoving} />
        </LargeAgent>
      ),
    };
  }
  if (chat === 'signedOut') {
    return {
      id: entry.id,
      isLarge: true,
      questions,
      view: <SignInPrompt key={entry.id} {...data} hidden={hidden} entry={entry} state={t('accounts.signedOut')} command="claude" says={t('chat.guideFirst', { agent: entry.label })} press={addPress} menu={menu} answer={answer} />,
    };
  }
  const state = {
    asking: checking,
    open: t('chat.here'),
    unconfirmed: t('chat.unconfirmed'),
    toInstall: t('board.chat.install'),
  }[chat];
  const fact = {
    asking: null,
    open: t('accounts.chatSentence.plain', { agent: entry.label }),
    unconfirmed: t('chat.next.loginUnconfirmed.body'),
    toInstall: t('chat.next.installGuide.body'),
  }[chat];
  return {
    id: entry.id,
    isLarge: false,
    questions,
    view: (
      <SmallAgent
        key={entry.id}
        {...data}
        hidden={hidden}
        entry={entry}
        block="agents-program"
        chat={chat === 'toInstall' ? undefined : { 'data-testid': 'agents-chat-state' }}
        state={state}
        press={press}
        menu={menu}
        fact={fact}
        answer={answer}
      />
    ),
  };
}
