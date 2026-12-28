import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { useAccountWords, useAgentAccounts } from '@/features/agent-accounts';
import { forgetAgentsPageSelection, selectedOnAgentsPage } from '@/shared/lib/agent-chat/agents-page-selection';
import { noteSignIn, useIsSignInRefused } from '@/shared/lib/agent-chat/refused-sign-ins';
import { announceAgentRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import { cn } from '@/shared/lib/cn';
import { TextPress } from '@/shared/ui/controls/text-press';

import { matchingAgents } from '../../model/agent-paths';
import type { ChatAgentEntry, ChatAgentList } from '../../model/chat-agents';
import { AddAccountDialog } from './AddAccountDialog';
import { ClaudeInTerminalPlate } from './ClaudeInTerminalPlate';
import { ClaudeAccounts, shownAccounts } from './ClaudeAccounts';
import type { FolderEntry } from './ConnectSheet';
import { GuidePlate } from './GuidePlate';
import { OtherAgents } from './OtherAgents';
import { Asking, ColumnHeads } from './plate';

const CLAUDE = 'claude-acp';
const CODEX = 'codex-acp';

/** As wide as every page's column, so that the words in a block start under the page's title. */
const BOARD = 'mx-auto grid w-full max-w-[var(--page-max)] px-4 pt-4 pb-5 @wide/page:pt-6' as const;

/**
 * Every agent on one page: a plate for each one a chat opens for, with the accounts its terminals use, how much of each is used,
 * and its chat; then every other agent, the ones on this computer first. `list` is null until this computer first answered.
 */
export function AgentsBoard({ list, finding, query, folder, above, onOpenChat, onRuntimesChanged }: {
  list: ChatAgentList | null;
  finding: boolean;
  /** The name typed in the bar: what does not match it is out of view. */
  query: string;
  folder: FolderEntry;
  above: ReactNode;
  onOpenChat: (runtimeId: string) => void;
  onRuntimesChanged: () => void;
}) {
  const t = useTranslations('agents');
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
  const matching = new Set(matchingAgents([...chats, ...list.here, ...list.others], query));
  const matches = (entry: ChatAgentEntry) => matching.has(entry);
  const noChatHere = chats.every((entry) => entry.lane.reason === 'install');
  /* The heads name the plates' columns, so they leave when a search leaves no plate. */
  const hasHead = chats.length === 0 || chats.some(matches);
  const noMatch = query.trim() !== '' && matching.size === 0;
  const shown = accounts ? shownAccounts(accounts) : null;
  const keyOfAll = accounts?.list.is === 'read' ? accounts.list.keyOfAll : null;
  const lost = accounts?.list.is === 'lost' ? accounts.list.why : null;
  // Adding one makes the new list, and for a list Atlas may not touch there is nothing to press.
  const canAdd = accounts?.list.is === 'read' || (lost?.is === 'listLost' && lost.why === 'damaged');
  /** The account that new tasks and new chats open on. */
  const picked = accounts?.list.is === 'read' ? accounts.list.accounts.find((account) => account.opensNewTasks) : null;
  const plateOf = (entry: ChatAgentEntry) => {
    if (entry.id !== CLAUDE) {
      const codex = entry.id === CODEX ? accounts?.codex : null;
      return (
        <GuidePlate
          entry={entry}
          signIn={codex ? words.signIn(codex.signIn, null, 'codex') : null}
          account={codex?.signIn.is === 'signedOut' ? 'out' : codex?.signIn.is === 'signedIn' || codex?.signIn.is === 'key' ? 'in' : null}
          isRefused={isCodexRefused && codex?.signIn.is === 'signedIn'}
          onAskAgain={codex ? () => accounts?.askAgain('codex') : null}
          onOpenChat={onOpenChat}
        />
      );
    }
    // An account added by hand stays to be seen when the program went.
    const hasRows = accounts !== null && shown !== null && (entry.runtime.cliPath !== null || shown.rows.length > 1);
    return (
      <ClaudeInTerminalPlate
        entry={entry}
        account={picked ?? null}
        hasSeveral={shown !== null && shown.rows.length > 1}
        under={canAdd ? (
          <TextPress data-testid="agents-add-account" className="gap-1.5" onClick={() => setAdding(true)}>
            <Plus size={14} aria-hidden />
            {t('accounts.add.action')}
          </TextPress>
        ) : null}
        height={shown?.height ?? 'short'}
        below={hasRows && keyOfAll !== null}
        rows={hasRows ? <ClaudeAccounts accounts={accounts} headsId={headsId} /> : null}
        onOpenChat={onOpenChat}
      />
    );
  };
  return (
    <div ref={board} className={cn(BOARD, 'gap-3 @wide/page:gap-4')}>
      {above}
      {!hasHead ? null : noChatHere ? (
        <header data-testid="agents-chat-empty" className="px-6 py-2 @wide/page:pt-4 @wide/page:pb-3">
          <h2 className="text-display leading-display font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">{t(list.here.length === 0 ? 'chat.empty.noneTitle' : 'chat.empty.title')}</h2>
          <p className="mt-1 break-keep text-body leading-body text-[color:var(--color-text-secondary)]">{t(list.here.length === 0 ? 'chat.empty.noneBody' : 'chat.empty.body')}</p>
        </header>
      ) : shown ? (
        <ColumnHeads id={headsId} choosing={shown.rows.length > 1} figures={shown.figures} />
      ) : null}
      {chats.map((entry) => (
        // Out of view, not gone: a plate keeps what it was asked.
        <div key={entry.id} hidden={!matches(entry)}>{plateOf(entry)}</div>
      ))}
      {noMatch ? <p role="status" className="px-6 py-2 text-body leading-body text-[color:var(--color-text-tertiary)]">{t('board.shelf.none', { query: query.trim() })}</p> : null}
      <OtherAgents here={list.here} others={list.others} matches={matches} finding={finding} folder={folder} onFindAgain={() => announceAgentRuntimesChanged()} onRuntimesChanged={onRuntimesChanged} />
      {accounts ? (
        <AddAccountDialog open={adding} accounts={accounts.list.is === 'read' ? accounts.list.accounts : []} nowMs={accounts.nowMs} onAdded={accounts.lookAgain} onClose={() => setAdding(false)} />
      ) : null}
    </div>
  );
}
