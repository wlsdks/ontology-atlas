import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { useAgentAccounts } from '@/features/agent-accounts';
import { forgetAgentsPageSelection, selectedOnAgentsPage } from '@/shared/lib/agent-chat/agents-page-selection';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { TextPress } from '@/shared/ui/controls/text-press';

import { useKeptRowFocus } from '../../lib/use-kept-row-focus';
import { matchingAgents } from '../../model/agent-paths';
import type { ChatAgentEntry, ChatAgentList } from '../../model/chat-agents';
import { useConnectTitle } from '../../model/use-connect-title';
import { homeRelative } from '../agent-actions';
import { AddAccountDialog } from './AddAccountDialog';
import { SmallAgent } from './agent-parts';
import { useClaudeAgent } from './ClaudeAgent';
import { useCodexAgent } from './CodexAgent';
import type { FolderEntry } from './ConnectSheet';
import { Asking } from './detail-parts';
import { OtherAgents } from './OtherAgents';
import { useConnectSheet } from './use-connect-sheet';

const CLAUDE = 'claude-acp';
const CODEX = 'codex-acp';

const BOARD = 'mx-auto grid w-full max-w-[var(--page-max)] gap-8 px-4 py-6' as const;

/**
 * Where the blocks stand, by whether a large Claude leads them and how many come after it. Two columns under it, or, on a page
 * wide enough, one beside it: 33.5% is the least that holds a small agent's three lines and its press at 90rem, and leaves
 * Claude the width its two limits need. A wide page has room for three beside one another where four or more would stand higher
 * than it. A single other one takes the whole width of a page too narrow for two.
 */
function placesOf(leads: boolean, others: number): string {
  const columns = others === 1 && leads ? 'grid-cols-1' : 'grid-cols-2 @max-[40rem]/page:grid-cols-1';
  if (!leads) return cn(columns, others > 2 && '@[90rem]/page:grid-cols-3');
  if (others === 0 || others > 3) return cn(columns, '[&>:first-child]:col-span-full', others > 3 && '@[90rem]/page:grid-cols-3');
  const beside = { 1: '', 2: '@[90rem]/page:[&>:first-child]:row-span-2', 3: '@[90rem]/page:[&>:first-child]:row-span-3' }[others];
  // As high as one account with its figures, so that the ones beside it stay where they are when those arrive.
  return cn(columns, '[&>:first-child]:col-span-full @[90rem]/page:grid-cols-[minmax(0,1fr)_33.5%] @[90rem]/page:[&>:first-child]:col-span-1 @[90rem]/page:[&>:first-child]:min-h-59', beside);
}
const NONE: readonly ChatAgentEntry[] = [];

/**
 * Every agent on one page: a block for each one on this computer or that a chat opens for, Claude first and largest; then a
 * list of every other agent. `list` is null until this computer first answered.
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
  const titleOf = useConnectTitle();
  const { chats, here, others } = list ?? { chats: NONE, here: NONE, others: NONE };
  const chatOf = (id: string) => chats.find((entry) => entry.id === id) ?? null;
  const codexEntry = chatOf(CODEX);
  const accounts = useAgentAccounts({ codex: codexEntry !== null && codexEntry.runtime.cliPath !== null });
  const [adding, setAdding] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  const matching = new Set(matchingAgents([...chats, ...here, ...others], query, t.raw('board.shelf.alsoCalled') as Record<string, string>));
  const isHidden = (entry: ChatAgentEntry | null) => entry !== null && !matching.has(entry);

  const lost = accounts?.list.is === 'lost' ? accounts.list.why : null;
  // Adding one makes the new list, and for a list Atlas may not touch there is nothing to press.
  const canAdd = accounts?.list.is === 'read' || (lost?.is === 'listLost' && lost.why === 'damaged');
  const claude = useClaudeAgent({
    id: CLAUDE,
    entry: chatOf(CLAUDE),
    accounts,
    addPress: canAdd ? (
      <TextPress data-testid="agents-add-account" className="gap-2" onClick={() => setAdding(true)}>
        <Plus size={14} aria-hidden />
        {t('accounts.add.action')}
      </TextPress>
    ) : null,
    naming,
    onName: setNaming,
    hidden: isHidden(chatOf(CLAUDE)),
    onOpenChat,
  });
  const codex = useCodexAgent({ id: CODEX, entry: codexEntry, accounts, hidden: isHidden(codexEntry), onOpenChat });

  /* Another screen named the agent this visit is for; it may stand below the fold. */
  const board = useRef<HTMLDivElement>(null);
  const isThere = list !== null;
  useEffect(() => {
    const named = isThere ? selectedOnAgentsPage() : null;
    if (named === null) return;
    forgetAgentsPageSelection();
    board.current?.querySelector(`[data-testid="agents-plate-${CSS.escape(named)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [isThere]);
  const { installs, open, sheet } = useConnectSheet({ here, others, finding, folder, page: board, onRuntimesChanged });
  // An agent that changes its size is drawn anew, and the press that did it may go with the old one.
  const keptFocus = useKeptRowFocus<HTMLUListElement>('data-agent', 'first');

  if (list === null) {
    return (
      <div className={BOARD}>
        {above}
        <p data-testid="agents-detecting" className="px-6 text-body leading-body text-[color:var(--color-text-tertiary)]"><Asking>{t('chat.detecting')}</Asking></p>
      </div>
    );
  }
  const views = [claude, codex].filter((view) => view !== null);
  const shown = [...chats, ...here].filter((entry) => !isHidden(entry));
  const leads = claude?.isLarge === true && !isHidden(chatOf(CLAUDE));
  const noChatHere = chats.every((entry) => entry.lane.reason === 'install');
  const isEmptySaid = noChatHere && (chats.length === 0 || chats.some((entry) => matching.has(entry)));
  const isNoneHere = here.length === 0;
  return (
    <div ref={board} className={BOARD}>
      {above}
      {isEmptySaid ? (
        <header data-testid="agents-chat-empty" className="px-6 break-keep">
          <h2 className="text-display leading-display tracking-display font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">{t(isNoneHere ? 'chat.empty.noneTitle' : 'chat.empty.title')}</h2>
          <p className="mt-1 text-body leading-body text-[color:var(--color-text-secondary)]">{t(isNoneHere ? 'chat.empty.noneBody' : 'chat.empty.body')}</p>
        </header>
      ) : null}
      {/* Out of view, not gone: an agent keeps what it was asked. */}
      <ul {...keptFocus} hidden={shown.length === 0} data-testid="agents-here" className={cn('grid gap-3', placesOf(leads, shown.length - (leads ? 1 : 0)))}>
        {views.map((agent) => agent.view)}
        {here.map((entry) => {
          const program = homeRelative(entry.runtime.cliPath ?? '');
          return (
            <SmallAgent
              key={entry.id}
              data-agent={entry.id}
              entry={entry}
              hidden={isHidden(entry)}
              state={t('chat.terminalOnly')}
              press={<Button variant="fill" size="sm" aria-haspopup="dialog" aria-label={titleOf(entry)} data-testid={`agents-chat-row-${entry.id}`} onClick={() => open(entry.id)}>{t('chat.connectMcp')}</Button>}
              fact={<span title={program} className="block truncate font-mono text-label leading-body">{program}</span>}
            />
          );
        })}
      </ul>
      <OtherAgents agents={others.filter((entry) => matching.has(entry))} noMatchFor={query.trim() !== '' && matching.size === 0 ? query.trim() : null} installs={installs} finding={finding} onOpen={open} />
      {views.map((agent) => <Fragment key={agent.id}>{agent.questions}</Fragment>)}
      {sheet}
      {accounts ? (
        <AddAccountDialog
          open={adding}
          accounts={accounts.list.is === 'read' ? accounts.list.accounts : []}
          nowMs={accounts.nowMs}
          onAdded={(added) => {
            setAdding(false);
            setNaming(added);
            accounts.lookAgain();
          }}
          onClose={() => setAdding(false)}
        />
      ) : null}
    </div>
  );
}
