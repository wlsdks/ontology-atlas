import { useTranslations } from 'use-intl';

import type { SignInWords } from '@/features/agent-accounts';
import { AGENT_PROGRAMS } from '@/shared/contract/agent-programs';
import { cn } from '@/shared/lib/cn';
import { staysAfterClosing } from '@/shared/lib/desktop-shell/stays-after-closing';
import { planUsePreference } from '@/shared/lib/preferences/plan-use-preference';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { TextPress, textPressClass } from '@/shared/ui/controls/text-press';

import type { ChatAgentEntry } from '../../model/chat-agents';
import { useListCatchesUp } from '../../model/use-list-catches-up';
import { ExternalLink } from '../agent-actions';
import { OpenChatPress } from './detail-parts';
import { AgentPlate, Asking, ChatRow, Code, StateRow } from './plate';
import { RowMenu } from './RowMenu';

const command = AGENT_PROGRAMS.find(({ command: program }) => program === 'codex')!.signInCommand!;

/**
 * Codex, which installs and signs in by its own guide or a terminal: its chats use the sign-in its program has. `signIn` is what
 * that program just said, and `account` whether that was somebody (`in`) or nobody (`out`); without it the list's own detection speaks. `isRefused`:
 * the last chat was refused with that sign-in, whatever the program says of it.
 */
export function GuidePlate({ entry, signIn, account, isRefused, onAskAgain, onOpenChat }: {
  entry: ChatAgentEntry;
  signIn: SignInWords | null;
  account: 'in' | 'out' | null;
  isRefused: boolean;
  /** Asks its program once more who is signed in; null where that is not asked. */
  onAskAgain: (() => void) | null;
  onOpenChat: (runtimeId: string) => void;
}) {
  const t = useTranslations('agents');
  const { runtime, lane } = entry;
  const isInMenuBar = planUsePreference.use() && staysAfterClosing();
  useListCatchesUp(entry, account);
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
  const signedOut = lane.reason === 'signIn' || account === 'out';
  const state = (() => {
    if (signedOut) return t('accounts.signedOut');
    if (isRefused) return t('accounts.signInAgain');
    if (signIn) return <span className={cn(signIn.tone === 'known' && signIn.text !== null && 'text-[color:var(--color-text-tertiary)]')}>{signIn.text ?? signIn.note}</span>;
    if (asking) return <Asking>{t(`board.chat.${lane.reason}`)}</Asking>;
    return lane.reason === 'ready' ? t('chat.signedIn') : t(`board.chat.${lane.reason}`);
  })();
  const chat = (() => {
    if (signedOut) return t('chat.guideFirst', { agent: entry.label });
    if (asking) return <Asking>{t(`board.chat.${lane.reason}`)}</Asking>;
    return lane.reason === 'loginUnconfirmed' ? t('chat.next.loginUnconfirmed.body') : t('accounts.chatSentence.same', { agent: entry.label });
  })();
  return (
    <AgentPlate {...plate}>
      <StateRow
        data-testid="agents-account"
        title={state}
        says={
          signedOut
            ? t.rich('chat.signInByCommand', { command: () => <Code>{command}</Code> })
            : isRefused
            ? t.rich('chat.signInAgainByCommand', { command: () => <Code>{command}</Code> })
            : t(isInMenuBar ? 'accounts.usage.codexInMenuBar' : 'accounts.usage.codex')
        }
        press={
          signedOut || isRefused ? <CopyCommand command={command} /> : null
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
          lane.action === 'chat' && !signedOut ? <OpenChatPress entry={entry} onOpenChat={onOpenChat} /> : null
        }
      />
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
