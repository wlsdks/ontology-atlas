import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { AccountState } from '@/features/agent-accounts';
import { CLAUDE_CODE_SETUP } from '@/shared/config/agent/claude-code-setup';
import { textPressClass } from '@/shared/ui/controls/text-press';

import type { ChatAgentEntry } from '../../model/chat-agents';
import { chatInTerminalOf } from '../../model/chat-in-terminal';
import { useListCatchesUp } from '../../model/use-list-catches-up';
import { ExternalLink } from '../agent-actions';
import { OpenChatPress } from './detail-parts';
import { AgentPlate, Asking, ChatRow, StateRow, type PlateHeight } from './plate';

/**
 * Claude where the chat runs the person's own Claude Code: Atlas installs and signs in nothing, so the chat goes by the
 * terminal's account, which `signIn` tells and `rows` draw.
 */
export function ClaudeInTerminalPlate({ entry, signIn, under, height, below, rows, onOpenChat }: {
  entry: ChatAgentEntry;
  signIn: AccountState['signIn'] | null;
  under: ReactNode;
  height: PlateHeight;
  below: boolean;
  rows: ReactNode | null;
  onOpenChat: (runtimeId: string) => void;
}) {
  const t = useTranslations('agents');
  const { runtime, lane } = entry;
  const chat = chatInTerminalOf(signIn, lane);

  useListCatchesUp(entry, chat === 'open' ? 'in' : chat === 'signedOut' ? 'out' : null);

  const says = {
    asking: <Asking>{t('board.chat.checking')}</Asking>,
    open: t(rows === null ? 'accounts.chatSentence.plain' : 'accounts.chatSentence.same', { agent: entry.label }),
    signedOut: t('chat.guideFirst', { agent: entry.label }),
    unconfirmed: <><span className="text-[color:var(--color-text-primary)]">{t('chat.unconfirmed')}</span> {t('chat.next.loginUnconfirmed.inTerminal')}</>,
    toInstall: t('chat.next.installGuide.body', { agent: entry.label }),
  }[chat];
  const press = chat === 'open' || chat === 'unconfirmed' ? (
    <OpenChatPress entry={entry} onOpenChat={onOpenChat} />
  ) : chat === 'toInstall' ? (
    <ExternalLink href={CLAUDE_CODE_SETUP} testId="agents-install-claude" className={textPressClass({ lead: true })}>{t('board.chatAction.installGuide')}</ExternalLink>
  ) : null;
  const plate = { runtime, name: entry.label, 'data-testid': `agents-plate-${runtime.id}`, 'data-runtime-row-state': runtime.state, 'data-chat-state': chat } as const;

  if (rows === null && chat === 'toInstall') {
    return (
      <AgentPlate {...plate} height="short">
        <StateRow data-testid="agents-program" title={t('chat.installsItself')} says={says} press={press} />
      </AgentPlate>
    );
  }
  return (
    <AgentPlate {...plate} under={rows === null ? null : under} height={rows === null ? 'short' : height} below={below}>
      {rows ?? <StateRow data-testid="agents-program" title={t('chat.here')} />}
      <ChatRow data-testid="agents-chat-state" says={says} press={press} />
    </AgentPlate>
  );
}
