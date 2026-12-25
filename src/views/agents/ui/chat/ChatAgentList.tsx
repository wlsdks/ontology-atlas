import { useId } from 'react';
import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { announceAcpRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import { cn } from '@/shared/lib/cn';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { Input } from '@/shared/ui/fields/input';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { matchesShelfQuery } from '../../model/agent-paths';
import type { ChatAgentEntry, ChatAgentList as ChatAgentListModel } from '../../model/chat-agents';

const FOCUS = 'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
const HOVER = 'transition-colors hover:bg-[color:var(--color-overlay-2)]';

/**
 * Every agent in the registry: the ones a chat opens for, then the others behind one line that counts them.
 * The chosen row wears the page's own ground and runs into it.
 */
export function ChatAgentList({ list, detecting, finding, selectedId, onSelect }: {
  list: ChatAgentListModel;
  detecting: boolean;
  finding: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const t = useTranslations('agents');
  const othersId = useId();
  const [query, setQuery] = useArrivalMemory('agents:list-query', '');
  const scroll = useKeptScroll('agents:list');
  /** Unfolded by hand, or because the chosen agent stands in there. */
  const [chosenOpen, setOthersOpen] = useArrivalMemory<boolean | null>('agents:not-here-open', null);
  const othersOpen = chosenOpen ?? list.others.some((entry) => entry.id === selectedId);
  const others = list.others.filter((entry) => matchesShelfQuery({ ...entry.runtime, label: `${entry.label} ${entry.runtime.label}` }, query));
  const rows = (entries: readonly ChatAgentEntry[], testId: string, saysState: boolean) => (
    <ul data-testid={testId}>
      {entries.map((entry) => (
        <li key={entry.id}>
          <AgentRow entry={entry} saysState={saysState} selected={entry.id === selectedId} onSelect={() => onSelect(entry.id)} />
        </li>
      ))}
    </ul>
  );
  return (
    <nav aria-label={t('chat.listLabel')} data-testid="agents-chat-list" className="flex min-h-0 w-62 flex-none flex-col bg-[color:var(--color-frame)]">
      <div ref={scroll} className="atlas-scroll-quiet min-h-0 flex-1 overflow-y-auto py-2">
        {detecting ? (
          <p role="status" className="px-5 py-2 text-label leading-label text-[color:var(--color-text-tertiary)]">{t('chat.detecting')}</p>
        ) : (
          <>
            {rows(list.chats, 'agents-chat-here', true)}
            {list.others.length > 0 ? (
              <button
                type="button"
                aria-expanded={othersOpen}
                aria-controls={othersId}
                data-testid="agents-not-here-toggle"
                onClick={() => setOthersOpen(!othersOpen)}
                className={cn('mx-2 flex w-[calc(100%-1rem)] items-center justify-between gap-3 rounded-card p-3 text-left text-body leading-body text-[color:var(--color-text-secondary)] hover:text-[color:var(--color-text-primary)]', HOVER, FOCUS)}
              >
                <span className="min-w-0 break-keep">{othersOpen ? t('chat.hideOthers') : t('chat.others', { count: list.others.length })}</span>
                <ChevronRight size={ICON_SIZE.sm} aria-hidden className={cn('shrink-0 text-[color:var(--color-text-tertiary)] transition-transform duration-[var(--motion-fast)]', othersOpen && 'rotate-90')} />
              </button>
            ) : null}
            <div id={othersId} hidden={!othersOpen}>
              {othersOpen ? (
                <>
                  <div className="px-2 pt-1 pb-2">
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
                      // The frame is lighter than the page a field usually stands on; its faintest ink would not read here.
                      className="w-full placeholder:text-[color:var(--color-text-tertiary)]"
                    />
                  </div>
                  {rows(others, 'agents-not-here', false)}
                  {others.length === 0 ? (
                    <p className="px-5 py-2 text-label leading-label text-[color:var(--color-text-tertiary)]">{t('board.shelf.none', { query: query.trim() })}</p>
                  ) : null}
                </>
              ) : null}
            </div>
          </>
        )}
      </div>
      <div className="flex-none p-2">
        <button
          type="button"
          data-testid="agents-find-again"
          // Not `disabled`: WebKit would take the focus from it.
          aria-disabled={finding || undefined}
          // The agent's page reads the computer for itself, so it hears the press as the list does.
          onClick={() => {
            if (!finding) announceAcpRuntimesChanged();
          }}
          className={cn('flex h-8 w-full items-center rounded-card px-3 text-label leading-label text-[color:var(--color-text-secondary)] hover:text-[color:var(--color-text-primary)] aria-disabled:pointer-events-none aria-disabled:text-[color:var(--color-text-tertiary)]', HOVER, FOCUS)}
        >
          {finding ? t('board.finding') : t('board.findAgain')}
        </button>
      </div>
    </nav>
  );
}

/** `saysState` is for the agents a chat opens for; every other one would say the same, and its own page does. */
function AgentRow({ entry, saysState, selected, onSelect }: { entry: ChatAgentEntry; saysState: boolean; selected: boolean; onSelect: () => void }) {
  const t = useTranslations('agents');
  return (
    <button
      type="button"
      aria-current={selected || undefined}
      data-testid={`agents-chat-row-${entry.id}`}
      data-runtime-row-state={entry.runtime.state}
      onClick={onSelect}
      className={cn('ml-2 grid gap-1 px-3 py-2 text-left', selected ? 'w-[calc(100%-0.5rem)] rounded-l-card bg-[color:var(--color-elevated)]' : cn('w-[calc(100%-1rem)] rounded-card', HOVER), FOCUS)}
    >
      <span className={cn('truncate text-body leading-body text-[color:var(--color-text-primary)]', selected ? 'font-[var(--font-weight-emphasis)]' : 'font-[var(--font-weight-signature)]')}>{entry.label}</span>
      {saysState ? (
        <span className={cn('truncate text-label leading-label', selected ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)]')}>
          {entry.lane.reason === 'ready' ? t('chat.signedIn') : t(`board.chat.${entry.lane.reason}`)}
        </span>
      ) : null}
    </button>
  );
}
