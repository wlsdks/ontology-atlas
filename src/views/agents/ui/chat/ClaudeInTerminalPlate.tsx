import { useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { AccountState } from '@/features/agent-accounts';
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
import { textPressClass } from '@/shared/ui/controls/text-press';

import type { ChatAgentEntry } from '../../model/chat-agents';
import { chatInTerminalOf } from '../../model/chat-in-terminal';
import { useListCatchesUp } from '../../model/use-list-catches-up';
import { ExternalLink } from '../agent-actions';
import { OpenChatPress } from './detail-parts';
import { AgentPlate, Asking, ChatRow, StateRow, type PlateHeight } from './plate';
import { RowMenu } from './RowMenu';

/**
 * Claude where the chat runs the person's own Claude Code: Atlas installs and signs in nothing, so the chat goes by
 * `account`, the one of the `rows` that a new one opens on. What an earlier Atlas installed or signed in goes from its menu.
 */
export function ClaudeInTerminalPlate({ entry, account, hasSeveral, under, height, below, rows, onOpenChat }: {
  entry: ChatAgentEntry;
  account: Pick<AccountState, 'signIn' | 'isComputer'> | null;
  hasSeveral: boolean;
  under: ReactNode;
  height: PlateHeight;
  below: boolean;
  rows: ReactNode | null;
  onOpenChat: (runtimeId: string) => void;
}) {
  const t = useTranslations('agents');
  const tSetup = useTranslations('agentSetup');
  const { runtime, lane } = entry;
  const chat = chatInTerminalOf(account, lane);

  useListCatchesUp(entry, chat === 'open' ? 'in' : chat === 'signedOut' ? 'out' : null);

  const { plan, isRemoving, removed, error, waitsForKeychain, remove } = useAgentRemoval(runtime.id);
  const [asking, setAsking] = useState<'setup' | 'signIn' | null>(null);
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
    <div className="grid gap-2">
      {isRemoving ? <p role="status">{tSetup('remove.removing')}</p> : null}
      {waitsForKeychain ? <KeychainWaitLine /> : null}
      {error ? <RemoveErrorLine error={error} /> : null}
      {removed ? <RemovedLine plan={plan} removed={removed} /> : null}
    </div>
  ) : null;

  const says = {
    asking: <Asking>{t('board.chat.checking')}</Asking>,
    open: t(rows === null ? 'accounts.chatSentence.plain' : hasSeveral ? 'accounts.chatSentence.picked' : 'accounts.chatSentence.same', { agent: entry.label }),
    signedOut: t('chat.guideFirst', { agent: entry.label }),
    unconfirmed: <><span className="text-[color:var(--color-text-primary)]">{t('chat.unconfirmed')}</span> {t('chat.next.loginUnconfirmed.body')}</>,
    toInstall: t('chat.next.installGuide.body', { agent: entry.label }),
  }[chat];
  const next = chat === 'open' || chat === 'unconfirmed' ? (
    <OpenChatPress entry={entry} disabled={isRemoving} onOpenChat={onOpenChat} />
  ) : chat === 'toInstall' ? (
    <ExternalLink href={CLAUDE_CODE_SETUP} testId="agents-install-claude" className={textPressClass({ lead: true })}>{t('board.chatAction.installGuide')}</ExternalLink>
  ) : null;
  const plate = { runtime, name: entry.label, 'data-testid': `agents-plate-${runtime.id}`, 'data-runtime-row-state': runtime.state, 'data-chat-state': chat } as const;

  if (rows === null && chat === 'toInstall') {
    return (
      <AgentPlate {...plate} height="short">
        <StateRow data-testid="agents-program" title={t('chat.installsItself')} says={says} press={next} menu={menu} />
        {answer ? <ChatRow says={answer} /> : null}
        {questions}
      </AgentPlate>
    );
  }
  return (
    <AgentPlate {...plate} under={rows === null ? null : under} height={rows === null ? 'short' : height} below={below}>
      {rows ?? <StateRow data-testid="agents-program" title={t('chat.here')} />}
      <ChatRow data-testid="agents-chat-state" says={says} press={next} menu={menu}>{answer}</ChatRow>
      {questions}
    </AgentPlate>
  );
}
