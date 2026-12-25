import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { AgentClientId } from '@/entities/vault-session';
import { useAccountWords, useAgentAccounts } from '@/features/agent-accounts';
import { SETS_UP_IN_APP, useSheetRequestEndsOnLeave } from '@/features/agent-setup';
import { forgetAgentsPageSelection, selectedOnAgentsPage } from '@/shared/lib/agent-chat/agents-page-selection';
import { noteSignIn, useIsSignInRefused } from '@/shared/lib/agent-chat/refused-sign-ins';
import { cn } from '@/shared/lib/cn';
import { TextPress } from '@/shared/ui/controls/text-press';

import type { ChatAgentList } from '../../model/chat-agents';
import { AddAccountDialog } from './AddAccountDialog';
import { ClaudeAccounts, shownAccounts } from './ClaudeAccounts';
import { GuidePlate } from './GuidePlate';
import { OtherAgents } from './OtherAgents';
import { OwnSignInPlate } from './OwnSignInPlate';
import { Asking, ColumnHeads } from './plate';

const CODEX = 'codex-acp';

/** As wide as every page's column, so that the words in a block start under the page's title. */
const BOARD = 'mx-auto grid w-full max-w-[var(--page-max)] px-4 pt-4 pb-5 xl:pt-6' as const;

/**
 * Every agent on one page: a plate for each one a chat opens for, with the accounts its terminals use, how much of each is used,
 * and its chat; the other agents behind one line below. `list` is null until this computer first answered.
 */
export function AgentsBoard({ list, finding, mcpClients, above, onOpenChat, onOpenMcp, onRuntimesChanged }: {
  list: ChatAgentList | null;
  finding: boolean;
  mcpClients: ReadonlySet<AgentClientId>;
  above: ReactNode;
  onOpenChat: (runtimeId: string) => void;
  onOpenMcp: (client: AgentClientId) => void;
  onRuntimesChanged: () => void;
}) {
  const t = useTranslations('agents');
  useSheetRequestEndsOnLeave();
  const chats = list?.chats ?? [];
  const accounts = useAgentAccounts({ codex: chats.some((entry) => entry.id === CODEX && entry.runtime.cliPath !== null) });
  const codexNow = accounts?.codex?.signIn.is;
  const isCodexRefused = useIsSignInRefused(CODEX);
  useEffect(() => {
    if (codexNow === 'signedOut') noteSignIn(CODEX, 'holds');
  }, [codexNow]);
  const words = useAccountWords(accounts?.nowMs ?? 0);
  const headsId = useId();
  const [adding, setAdding] = useState(false);

  /* Another screen named the agent this visit is for; its plate may stand below the fold. */
  const board = useRef<HTMLDivElement>(null);
  const isThere = list !== null;
  useEffect(() => {
    const named = isThere ? selectedOnAgentsPage() : null;
    if (named === null) return;
    forgetAgentsPageSelection();
    board.current?.querySelector(`[data-testid="agents-plate-${CSS.escape(named)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [isThere]);

  if (list === null) {
    return (
      <div className={cn(BOARD, 'gap-4')}>
        {above}
        <p data-testid="agents-detecting" className="px-6 text-body leading-body"><Asking>{t('chat.detecting')}</Asking></p>
      </div>
    );
  }
  const noneHere = chats.every((entry) => entry.lane.reason === 'install');
  const shown = accounts ? shownAccounts(accounts) : null;
  const keyOfAll = accounts?.list.is === 'read' ? accounts.list.keyOfAll : null;
  const lost = accounts?.list.is === 'lost' ? accounts.list.why : null;
  // Adding one makes the new list, and for a list Atlas may not touch there is nothing to press.
  const canAdd = accounts?.list.is === 'read' || (lost?.is === 'listLost' && lost.why === 'damaged');
  const afresh = () => accounts?.lookAfresh();
  return (
    <div ref={board} className={cn(BOARD, 'gap-3 xl:gap-4')}>
      {above}
      {noneHere ? (
        <header data-testid="agents-chat-empty" className="px-6 py-2 xl:pt-4 xl:pb-3">
          <h2 className="text-display leading-display font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">{t('chat.empty.title')}</h2>
          <p className="mt-1 break-keep text-body leading-body text-[color:var(--color-text-secondary)]">{t('chat.empty.body')}</p>
        </header>
      ) : shown ? (
        <ColumnHeads id={headsId} choosing={shown.rows.length > 1} figures={shown.figures} />
      ) : null}
      {chats.map((entry) => {
        if (!SETS_UP_IN_APP.has(entry.id)) {
          const codex = entry.id === CODEX ? accounts?.codex : null;
          return (
            <GuidePlate
              key={entry.id}
              entry={entry}
              signIn={codex ? words.signIn(codex.signIn, null, 'codex') : null}
              isSignedOut={codex?.signIn.is === 'signedOut'}
              isRefused={isCodexRefused && codex?.signIn.is === 'signedIn'}
              onAskAgain={codex ? () => accounts?.askAgain('codex') : null}
              onChecked={afresh}
              onOpenChat={onOpenChat}
            />
          );
        }
        // An account added by hand stays to be seen when the program went.
        const hasRows = accounts !== null && shown !== null && (entry.runtime.cliPath !== null || shown.rows.length > 1);
        return (
          <OwnSignInPlate
            key={entry.id}
            entry={entry}
            under={
              canAdd ? (
                <TextPress data-testid="agents-add-account" className="gap-1.5" onClick={() => setAdding(true)}>
                  <Plus size={14} aria-hidden />
                  {t('accounts.add.action')}
                </TextPress>
              ) : null
            }
            height={shown?.height ?? 'short'}
            below={hasRows && keyOfAll !== null}
            rows={hasRows ? <ClaudeAccounts accounts={accounts} headsId={headsId} /> : null}
            onOpenChat={onOpenChat}
            onChecked={afresh}
            onRuntimesChanged={onRuntimesChanged}
          />
        );
      })}
      <OtherAgents others={list.others} finding={finding} openAtFirst={noneHere} mcpClients={mcpClients} onOpenMcp={onOpenMcp} />
      {accounts ? (
        <AddAccountDialog open={adding} accounts={accounts.list.is === 'read' ? accounts.list.accounts : []} nowMs={accounts.nowMs} onAdded={accounts.lookAgain} onClose={() => setAdding(false)} />
      ) : null}
    </div>
  );
}
