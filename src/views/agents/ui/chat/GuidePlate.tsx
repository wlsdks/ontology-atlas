import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { authRepairOf } from '@/features/acp-session';
import type { SignInWords } from '@/features/agent-accounts';
import { IS_CODEX_IN_TERMINAL } from '@/shared/config/agent/codex-in-terminal';
import { cn } from '@/shared/lib/cn';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { TextPress, textPressClass } from '@/shared/ui/controls/text-press';

import type { ChatAgentEntry } from '../../model/chat-agents';
import { useListCatchesUp } from '../../model/use-list-catches-up';
import { ExternalLink } from '../agent-actions';
import { CheckDialog, DetailsDialog } from './AgentDialogs';
import { OpenChatPress, useCheckOf } from './detail-parts';
import { AgentPlate, Asking, ChatRow, Code, StateRow } from './plate';
import { RowMenu } from './RowMenu';

/**
 * An agent that installs and signs in by its own guide or a terminal: its chats use the sign-in its program has. `signIn` is what
 * that program just said, and `account` whether that was somebody (`in`) or nobody (`out`); without it the list's own detection speaks. `isRefused`:
 * the last chat was refused with that sign-in, whatever the program says of it.
 */
export function GuidePlate({ entry, signIn, account, isRefused, onAskAgain, onChecked, onOpenChat }: {
  entry: ChatAgentEntry;
  signIn: SignInWords | null;
  account: 'in' | 'out' | null;
  isRefused: boolean;
  /** Asks its program once more who is signed in; null where that is not asked. */
  onAskAgain: (() => void) | null;
  onChecked: () => void;
  onOpenChat: (runtimeId: string) => void;
}) {
  const t = useTranslations('agents');
  const { runtime, lane } = entry;
  const doctor = useCheckOf(entry);
  useListCatchesUp(entry, account);
  const isSignedOut = account === 'out';
  const [reading, setReading] = useState<'details' | 'check' | null>(null);
  const check = () => {
    setReading('check');
    onChecked();
    void doctor.scan();
  };
  const plate = { runtime, name: entry.label, height: 'short', 'data-testid': `agents-plate-${runtime.id}`, 'data-runtime-row-state': runtime.state } as const;

  if (lane.action === 'installGuide') {
    return (
      <AgentPlate {...plate}>
        <StateRow
          data-testid="agents-account"
          title={t(lane.reason === 'install' ? 'chat.installsItself' : 'board.chat.cantDetect')}
          says={t(lane.reason === 'install' ? 'chat.next.installGuide.body' : 'chat.next.cantDetect.body', { agent: entry.label })}
          press={
            runtime.website ? (
              <ExternalLink href={runtime.website} testId="app-settings-runtime-install" className={textPressClass({ lead: true })}>{t('board.chatAction.installGuide')}</ExternalLink>
            ) : null
          }
        />
      </AgentPlate>
    );
  }

  const asking = lane.reason === 'checking' || lane.reason === 'detecting';
  // A chat may lack Node.js as well; its own row says that, and the sign-in in a terminal does not wait for it.
  const chatIsSignedOut = lane.reason === 'signIn';
  const signedOut = chatIsSignedOut || isSignedOut;
  const { command } = authRepairOf(runtime.id);
  const state = (() => {
    if (signedOut) return t('accounts.signedOut');
    if (isRefused) return t('accounts.signInAgain');
    if (signIn) return <span className={cn(signIn.tone === 'known' && signIn.text !== null && 'text-[color:var(--color-text-tertiary)]')}>{signIn.text ?? signIn.note}</span>;
    if (asking) return <Asking>{t(`board.chat.${lane.reason}`)}</Asking>;
    return lane.reason === 'ready' ? t('chat.signedIn') : t(`board.chat.${lane.reason}`);
  })();
  const chat = (() => {
    if (chatIsSignedOut || (isSignedOut && lane.action === 'chat')) return t('chat.guideFirst', { agent: entry.label });
    if (asking) return <Asking>{t(`board.chat.${lane.reason}`)}</Asking>;
    if (lane.action === 'check') return t(lane.reason === 'needsNode' ? 'chat.next.needsNode.body' : 'chat.next.needsUv.body');
    return lane.reason === 'loginUnconfirmed' ? t('chat.next.loginUnconfirmed.body') : t('accounts.chatSentence.same', { agent: entry.label });
  })();
  return (
    <AgentPlate {...plate}>
      <StateRow
        data-testid="agents-account"
        title={state}
        says={
          signedOut
            ? command
              ? t.rich('chat.signInByCommand', { command: () => <Code>{command}</Code> })
              : t('chat.next.signInGuide.body', { agent: entry.label })
            : isRefused && command
            ? t.rich('chat.signInAgainByCommand', { command: () => <Code>{command}</Code> })
            : runtime.id === 'codex-acp' ? t('accounts.usage.codex') : null
        }
        press={
          !signedOut && !isRefused ? null : command ? (
            <CopyCommand command={command} />
          ) : runtime.website ? (
            <ExternalLink href={runtime.website} testId="app-settings-runtime-install" className={textPressClass({ lead: true })}>{t('board.chatAction.signInGuide')}</ExternalLink>
          ) : null
        }
        menu={
          onAskAgain ? (
            <RowMenu label={t('accounts.menu', { name: entry.label })} testId="agents-account-menu" items={[{ label: t('accounts.checkSignIn'), testId: 'agents-account-check', onChoose: onAskAgain }]} />
          ) : null
        }
      />
      <ChatRow
        data-testid="agents-chat-state"
        data-chat-reason={lane.reason}
        says={chat}
        press={
          lane.action === 'chat' && !isSignedOut ? (
            <OpenChatPress entry={entry} onOpenChat={onOpenChat} />
          ) : lane.action === 'check' ? (
            <TextPress lead data-testid={`app-settings-runtime-check-${runtime.id}`} onClick={check}>{t('board.chatAction.check')}</TextPress>
          ) : null
        }
        menu={
          // Both look into the adapter, which a chat in a terminal does not use.
          runtime.id === 'codex-acp' && IS_CODEX_IN_TERMINAL ? null : <RowMenu
            label={t('chat.more', { agent: entry.label })}
            testId="agents-chat-menu"
            items={[
              { label: t('chat.check'), testId: 'agents-chat-check', onChoose: check },
              { label: t('chat.details'), testId: 'agents-chat-details', onChoose: () => setReading('details') },
            ]}
          />
        }
      />
      <DetailsDialog entry={entry} open={reading === 'details'} onClose={() => setReading(null)} />
      <CheckDialog entry={entry} doctor={doctor} open={reading === 'check'} onClose={() => setReading(null)} />
    </AgentPlate>
  );
}

function CopyCommand({ command }: { command: string }) {
  const t = useTranslations('agents');
  const { state, copy } = useCopyFeedback();
  return (
    <TextPress lead data-testid="agents-chat-command" aria-label={state === 'copied' ? undefined : t('chat.copyCommandName', { command })} onClick={() => void copy(command)}>
      <span aria-live="polite">{t(state === 'copied' ? 'board.mcpAction.copied' : 'board.mcpAction.copyCommand')}</span>
    </TextPress>
  );
}
