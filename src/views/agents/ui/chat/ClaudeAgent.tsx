import { useState, type ReactNode } from 'react';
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
import { AgentName, agentData, PART, SmallAgent, type AgentView } from './agent-parts';
import { ClaudeAccounts, shownAccounts } from './ClaudeAccounts';
import { Asking, InstallGuideLink, OpenChatPress } from './detail-parts';
import { OneAccount } from './OneAccount';
import { RowMenu } from './RowMenu';
import { SignInPrompt } from './SignInPrompt';

/**
 * Claude, whose chat runs the person's own Claude Code: Atlas installs and signs in nothing, so the chat goes by the
 * terminal's account. What an earlier Atlas installed or signed in goes from its menu. A hook of the board, since the
 * answer to a removal and an open question outlive the change from one size to another.
 */
export function useClaudeAgent({ id, entry, accounts, addPress, hidden, onOpenChat }: {
  id: string;
  entry: ChatAgentEntry | null;
  accounts: AgentAccounts | null;
  /** Null where no account may be added. */
  addPress: ReactNode | null;
  hidden: boolean;
  onOpenChat: (runtimeId: string) => void;
}): AgentView | null {
  const t = useTranslations('agents');
  const tSetup = useTranslations('agentSetup');
  const { rows, hasFigures } = shownAccounts(accounts);
  const isRead = accounts?.list.is === 'read';
  /** The account a terminal has without Atlas setting one, which the chat uses too. */
  const terminals = accounts?.list.is === 'read' ? accounts.list.accounts.find((account) => account.isComputer) ?? null : null;
  const chat = entry && chatInTerminalOf(terminals?.signIn ?? null, entry.lane);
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
    <div className="grid gap-2 pb-3 text-body leading-body text-[color:var(--color-text-secondary)]">
      {isRemoving ? <p role="status">{tSetup('remove.removing')}</p> : null}
      {waitsForKeychain ? <KeychainWaitLine /> : null}
      {error ? <RemoveErrorLine error={error} /> : null}
      {removed ? <RemovedLine plan={plan} removed={removed} /> : null}
    </div>
  ) : null;
  const data = { ...agentData(entry), 'data-chat-state': chat };
  const press = chat === 'open' || chat === 'unconfirmed' ? (
    <OpenChatPress entry={entry} asTerminal={rows.length > 1} disabled={isRemoving} onOpenChat={onOpenChat} />
  ) : chat === 'toInstall' ? (
    <InstallGuideLink href={CLAUDE_CODE_SETUP} testId="agents-install-claude" />
  ) : null;
  const checking = <Asking>{t('board.chat.checking')}</Asking>;

  // An account added by hand stays to be seen when the program went.
  const hasRows = accounts !== null && (entry.runtime.cliPath !== null || rows.length > 1);
  if (chat === 'signedOut' && (!hasRows || (isRead && rows.length === 1))) {
    const items = [
      ...(terminals ? [{ label: t('accounts.checkSignIn'), testId: 'agents-account-check', onChoose: () => accounts?.askAgain(terminals.id) }] : []),
      ...removals.map((removal, index) => ({ ...removal, apart: terminals !== null && index === 0 })),
    ];
    return {
      id: entry.id,
      isLarge: true,
      questions,
      view: (
        <SignInPrompt
          key={entry.id}
          {...data}
          hidden={hidden}
          entry={entry}
          state={t(terminals && accounts?.checking.has(terminals.id) ? 'accounts.checking' : 'accounts.signedOut')}
          command="claude"
          // Only where Atlas knows the terminal's account does it look again by itself.
          says={accounts === null ? t('chat.guideFirst', { agent: entry.label }) : t('chat.signInThenBack')}
          press={addPress}
          menu={items.length > 0 ? <RowMenu label={t('accounts.menu', { name: t('accounts.computer') })} testId="agents-account-menu" items={items} disabled={isRemoving} /> : null}
          answer={answer}
        />
      ),
    };
  }
  if (hasRows) {
    const line = {
      open: null,
      asking: checking,
      // With several accounts the terminal's own row gives the command.
      signedOut: rows.length > 1 ? null : t('chat.guideFirst', { agent: entry.label }),
      unconfirmed: <>{t('chat.unconfirmed')} {t('chat.next.loginUnconfirmed.body')}</>,
      toInstall: t('chat.next.installGuide.body'),
    }[chat];
    // One account without figures takes one row; while the list is read, it most likely ends as that.
    if (accounts.list.is === 'reading' || (isRead && rows.length === 1 && !hasFigures)) {
      return {
        id: entry.id,
        isLarge: true,
        questions,
        view: (
          <OneAccount
            key={entry.id}
            {...data}
            hidden={hidden}
            entry={entry}
            accounts={accounts}
            account={rows[0] ?? null}
            // What the account itself says of its check stands under the name.
            line={chat === 'asking' ? null : line}
            press={<>{addPress}{press}</>}
            removals={removals}
            isRemoving={isRemoving}
            answer={answer}
          />
        ),
      };
    }
    return {
      id: entry.id,
      isLarge: true,
      questions,
      view: (
        <section key={entry.id} aria-label={entry.label} {...data} hidden={hidden} className={`${PART} pb-3`}>
          <header data-testid="agents-chat-state" className="flex min-w-0 items-center justify-between gap-6 pt-5 pb-3 @max-[54rem]/page:flex-wrap @max-[54rem]/page:gap-y-3">
            <AgentName entry={entry} size="large">{line}</AgentName>
            <div className="flex shrink-0 items-center gap-4">{addPress}{press}{menu}</div>
          </header>
          {answer}
          <ClaudeAccounts accounts={accounts} />
        </section>
      ),
    };
  }
  const state = {
    asking: checking,
    open: t('chat.here'),
    signedOut: t('accounts.signedOut'),
    unconfirmed: t('chat.unconfirmed'),
    toInstall: t('board.chat.install'),
  }[chat];
  const fact = {
    asking: null,
    open: t('accounts.chatSentence.plain', { agent: entry.label }),
    signedOut: null,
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
