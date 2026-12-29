import { useEffect } from 'react';
import { useTranslations } from 'use-intl';

import { useAccountWords, type AgentAccounts } from '@/features/agent-accounts';
import { AGENT_PROGRAMS } from '@/shared/contract/agent-programs';
import { noteSignIn, useIsSignInRefused } from '@/shared/lib/agent-chat/refused-sign-ins';
import { staysAfterClosing } from '@/shared/lib/desktop-shell/stays-after-closing';
import { planUsePreference } from '@/shared/lib/preferences/plan-use-preference';

import type { ChatAgentEntry } from '../../model/chat-agents';
import { useListCatchesUp } from '../../model/use-list-catches-up';
import { AccountRow } from './AccountRow';
import { agentData, LargeAgent, SmallAgent, type AgentView } from './agent-parts';
import { Asking, InstallGuideLink, OpenChatPress } from './detail-parts';
import { RowMenu } from './RowMenu';
import { SignInPrompt } from './SignInPrompt';

const command = AGENT_PROGRAMS.find(({ command: program }) => program === 'codex')!.signInCommand!;

/**
 * Codex, which installs and signs in by its own guide or a terminal: its chats use the sign-in its program has. What that
 * program just said goes before what the list of agents found, and a chat refused with a sign-in before both.
 */
export function useCodexAgent({ id, entry, accounts, hidden, onOpenChat }: {
  id: string;
  entry: ChatAgentEntry | null;
  accounts: AgentAccounts | null;
  hidden: boolean;
  onOpenChat: (runtimeId: string) => void;
}): AgentView | null {
  const t = useTranslations('agents');
  const words = useAccountWords(accounts?.nowMs ?? 0);
  const isInMenuBar = planUsePreference.use() && staysAfterClosing();
  const codex = accounts?.codex ?? null;
  const now = codex?.signIn.is;
  const isRefused = useIsSignInRefused(id) && now === 'signedIn';
  useEffect(() => {
    if (now === 'signedOut') noteSignIn(id, 'holds');
  }, [id, now]);
  useListCatchesUp(entry, now === 'signedOut' ? 'out' : now === 'signedIn' || now === 'key' ? 'in' : null);
  if (entry === null) return null;

  const { runtime, lane } = entry;
  const place = { ...agentData(entry), key: entry.id, entry, hidden };
  if (lane.action === 'installGuide') {
    const isMissing = lane.reason === 'install';
    return {
      id: entry.id,
      isLarge: false,
      view: (
        <SmallAgent
          {...place}
          key={place.key}
          state={t(isMissing ? 'board.chat.install' : 'board.chat.cantDetect')}
          press={runtime.website ? <InstallGuideLink href={runtime.website} testId="app-settings-runtime-install" /> : null}
          fact={isMissing ? t('chat.next.installGuide.body') : t('chat.next.cantDetect.body', { agent: entry.label })}
        />
      ),
    };
  }

  const isAsking = lane.reason === 'checking' || lane.reason === 'detecting';
  const signedOut = lane.reason === 'signIn' || now === 'signedOut';
  const menu = accounts && codex ? (
    <RowMenu label={t('accounts.menu', { name: entry.label })} testId="agents-account-menu" items={[{ label: t('accounts.checkSignIn'), testId: 'agents-account-check', onChoose: () => accounts.askAgain('codex') }]} />
  ) : null;
  const checking = accounts?.checking.has('codex') ? t('accounts.checking') : null;
  const canChat = lane.action === 'chat' && !signedOut;
  if (signedOut || isRefused) {
    return {
      id: entry.id,
      isLarge: true,
      view: (
        <SignInPrompt
          {...place}
          key={place.key}
          chatReason={lane.reason}
          state={t(signedOut ? 'accounts.signedOut' : 'accounts.signInAgain')}
          checking={checking}
          command={command}
          // Only where Atlas asks Codex does it look again by itself.
          says={signedOut ? (codex === null ? t('chat.guideFirst', { agent: entry.label }) : t('chat.signInThenBack')) : t('chat.refusedThenBack')}
          // The refusal ends only once a chat is answered.
          press={canChat ? <OpenChatPress quiet entry={entry} onOpenChat={onOpenChat} /> : null}
          menu={menu}
        />
      ),
    };
  }
  const isSignedIn = now === 'signedIn' || (codex === null && lane.reason === 'ready');
  const said = codex && !isSignedIn ? words.signIn(codex.signIn, null, 'codex') : null;
  const usage = t(isInMenuBar ? 'accounts.usage.codexInMenuBar' : 'accounts.usage.codex');
  const says = isSignedIn ? usage
    : isAsking ? <Asking>{t(`board.chat.${lane.reason}`)}</Asking>
    : lane.reason === 'loginUnconfirmed' ? t('chat.next.loginUnconfirmed.body') : usage;
  return {
    id: entry.id,
    isLarge: true,
    view: (
      <LargeAgent {...place} key={place.key} presses={canChat ? <OpenChatPress entry={entry} onOpenChat={onOpenChat} /> : null}>
        <div data-testid="agents-chat-state" data-chat-reason={lane.reason}>
          <AccountRow
            id={entry.id}
            name={t('accounts.computer')}
            signedIn={isSignedIn ? t('chat.signedIn') : null}
            address={said ? said.text : isSignedIn || isAsking ? null : t(`board.chat.${lane.reason}`)}
            checking={checking}
            note={said?.note ?? null}
            says={{ text: says }}
            menu={menu}
          />
        </div>
      </LargeAgent>
    ),
  };
}
