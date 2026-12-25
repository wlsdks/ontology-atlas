import { useId, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { AgentClientId } from '@/entities/vault-session';
import { announceAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import { cn } from '@/shared/lib/cn';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { TextPress } from '@/shared/ui/controls/text-press';
import { Input } from '@/shared/ui/fields/input';
import { MakerMark } from '@/shared/ui/marks/service-marks/vendor-mark';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { matchesShelfQuery } from '../../model/agent-paths';
import type { ChatAgentEntry } from '../../model/chat-agents';
import { markOf } from '../agent-actions';
import { DetailsDialog } from './AgentDialogs';

/** The folded line names a few of them, those the list puts first. */
const NAMED = 5;
const FOCUS = 'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]';

/** Every agent no chat opens for, behind one line that counts them, and the press that looks for all agents anew. */
export function OtherAgents({ others, finding, openAtFirst, mcpClients, onOpenMcp }: {
  others: readonly ChatAgentEntry[];
  finding: boolean;
  /** Where the agents Atlas knows best are missing, one of these may be the person's own. */
  openAtFirst: boolean;
  mcpClients: ReadonlySet<AgentClientId>;
  onOpenMcp: (client: AgentClientId) => void;
}) {
  const t = useTranslations('agents');
  const listId = useId();
  const [query, setQuery] = useArrivalMemory('agents:list-query', '');
  const [chosenOpen, setOpen] = useArrivalMemory<boolean | null>('agents:not-here-open', null);
  const open = chosenOpen ?? openAtFirst;
  const [shown, setShown] = useState<{ entry: ChatAgentEntry; open: boolean } | null>(null);
  const found = others.filter((entry) => matchesShelfQuery({ ...entry.runtime, label: `${entry.label} ${entry.runtime.label}` }, query));
  const client = shown?.entry.client?.id;
  const close = () => setShown((last) => last && { ...last, open: false });
  return (
    <section aria-label={t('chat.others', { count: others.length })} className="min-w-0 px-6 pt-1 xl:pt-2">
      <div className="flex min-w-0 items-center justify-between gap-6">
        {others.length > 0 ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={listId}
            data-testid="agents-not-here-toggle"
            onClick={() => setOpen(!open)}
            className={cn('group -my-1 flex min-w-0 items-center gap-3 rounded-chip py-1 text-left text-body leading-body text-[color:var(--color-text-secondary)] hover:text-[color:var(--color-text-primary)]', FOCUS)}
          >
            <span className="shrink-0">{t('chat.others', { count: others.length })}</span>
            {open ? null : (
              <span className="min-w-0 truncate text-[color:var(--color-text-tertiary)]">
                {t('chat.othersSome', { names: others.slice(0, NAMED).map((entry) => entry.label).join(', ') })}
              </span>
            )}
            <ChevronRight size={ICON_SIZE.sm} aria-hidden className={cn('shrink-0 text-[color:var(--color-text-tertiary)] transition-transform duration-[var(--motion-fast)]', open && 'rotate-90')} />
          </button>
        ) : <span />}
        <TextPress data-testid="agents-find-again" busy={finding} onClick={() => announceAcpRuntimesChanged()}>{t(finding ? 'board.finding' : 'board.findAgain')}</TextPress>
      </div>
      <div id={listId} hidden={!open}>
        {open && others.length > 0 ? (
          <>
            <Input
              aria-label={t('board.shelf.search')}
              size="md"
              type="search"
              autoComplete="off"
              spellCheck={false}
              value={query}
              placeholder={t('board.shelf.search')}
              data-testid="agents-shelf-search"
              onChange={(event) => setQuery(event.target.value)}
              className="mt-3 w-87 max-w-full xl:w-120"
            />
            <ul data-testid="agents-not-here" className="mt-2">
              {found.map((entry) => (
                <li key={entry.id} className="border-t border-[color:var(--color-border-soft)] first:border-t-0">
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    data-testid={`agents-chat-row-${entry.id}`}
                    onClick={() => setShown({ entry, open: true })}
                    className={cn('grid h-10 w-full min-w-0 grid-cols-[9.5rem_minmax(0,1fr)_auto] items-center gap-x-6 rounded-chip text-left text-body leading-body transition-colors hover:bg-[color:var(--color-overlay-1)] xl:grid-cols-[13rem_minmax(0,1fr)_auto] xl:gap-x-10', FOCUS)}
                  >
                    <span className="flex min-w-0 items-center gap-3 text-[color:var(--color-text-primary)]">
                      <MakerMark src={markOf(entry.runtime, entry.client).icon} size="sm" />
                      <span className="truncate">{entry.label}</span>
                    </span>
                    <span lang="en" className="truncate text-[color:var(--color-text-tertiary)]">{entry.runtime.description}</span>
                    <span className="text-[color:var(--color-text-secondary)]">{entry.runtime.cliPath === null ? null : t('chat.here')}</span>
                  </button>
                </li>
              ))}
            </ul>
            {found.length === 0 ? (
              <p className="py-2 text-body leading-body text-[color:var(--color-text-tertiary)]">{t('board.shelf.none', { query: query.trim() })}</p>
            ) : null}
          </>
        ) : null}
      </div>
      {shown ? (
        <DetailsDialog
          entry={shown.entry}
          open={shown.open}
          onClose={close}
          toMcp={
            client && mcpClients.has(client) ? (
              <TextPress lead data-testid={`agents-chat-to-mcp-${client}`} onClick={() => { close(); onOpenMcp(client); }}>{t('chat.toMcp')}</TextPress>
            ) : null
          }
        />
      ) : null}
    </section>
  );
}
