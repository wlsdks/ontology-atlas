import { ChevronRight } from 'lucide-react';
import { useLocale, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { Chip, RowButton } from '@/shared/ui';
import { Input } from '@/shared/ui/fields/input';
import { VendorMark } from '@/shared/ui/marks/service-marks/vendor-mark';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { matchesShelfQuery } from '../../model/agent-paths';
import type { ChatAgentEntry, ChatAgentList as ChatAgentListModel } from '../../model/chat-agents';
import { markOf, PathMark } from '../agent-actions';

/**
 * Every agent in the registry, in three groups: the ones on this computer, the ones to install, then
 * the ones this app cannot chat with yet, folded behind one line until asked for or searched. One press selects; the detail beside it holds every action.
 */
export function ChatAgentList({
  list,
  detecting,
  selectedId,
  onSelect,
}: {
  list: ChatAgentListModel;
  detecting: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const t = useTranslations('agents');
  const [query, setQuery] = useArrivalMemory('agents:list-query', '');
  const scroll = useKeptScroll('agents:list');
  const matches = (entry: ChatAgentEntry) => matchesShelfQuery({ ...entry.runtime, label: `${entry.label} ${entry.runtime.label}` }, query);
  const here = list.here.filter(matches);
  const available = list.available.filter(matches);
  const notHere = list.notHere.filter(matches);
  const searching = query.trim().length > 0;
  /** Unfolded by hand, or because the chosen agent stands in there. */
  const [notHereOpen, setNotHereOpen] = useArrivalMemory<boolean | null>('agents:not-here-open', null);
  const showsNotHere = notHereOpen ?? list.notHere.some((entry) => entry.id === selectedId);
  return (
    <nav
      aria-label={t('chat.listLabel')}
      data-testid="agents-chat-list"
      className="flex min-h-0 min-w-0 flex-col border-[color:var(--color-border-soft)] border-r"
    >
      <div className="px-3 pt-3 pb-2">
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
          className="w-full"
        />
      </div>
      <div ref={scroll} className="atlas-scroll-quiet min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {detecting ? (
          <p className="px-2.5 py-3 text-label leading-label text-[color:var(--color-text-tertiary)]">{t('chat.detecting')}</p>
        ) : (
          <>
            <Group
              title={t('chat.here')}
              count={here.length}
              testId="agents-chat-here"
              empty={searching ? null : t('chat.hereEmpty')}
              entries={here}
              selectedId={selectedId}
              onSelect={onSelect}
            />
            <Group
              title={t('chat.available')}
              count={available.length}
              testId="agents-shelf"
              empty={null}
              entries={available}
              selectedId={selectedId}
              onSelect={onSelect}
            />
            {/* Most of the registry cannot chat here: one line says how many, and a search still finds each. */}
            {!searching && notHere.length > 0 ? (
              <Chip
                size="md"
                tone="secondary"
                hoverInk="strong"
                hoverSurface="lift"
                aria-expanded={showsNotHere}
                data-testid="agents-not-here-toggle"
                className="mt-3 h-auto min-h-8 w-full justify-start gap-1.5 whitespace-normal border-transparent text-left"
                onClick={() => setNotHereOpen(!showsNotHere)}
              >
                <ChevronRight size={ICON_SIZE.sm} aria-hidden className={cn('shrink-0 transition-transform duration-[var(--motion-fast)]', showsNotHere && 'rotate-90')} />
                <span className="min-w-0 break-keep">{showsNotHere ? t('chat.hideNotHere') : t('chat.showNotHere', { count: notHere.length })}</span>
              </Chip>
            ) : null}
            <Group
              title={t('chat.notHere')}
              count={notHere.length}
              testId="agents-not-here"
              empty={null}
              entries={searching || showsNotHere ? notHere : []}
              selectedId={selectedId}
              onSelect={onSelect}
            />
            {searching && here.length + available.length + notHere.length === 0 ? (
              <p className="px-2.5 py-3 text-label leading-label text-[color:var(--color-text-tertiary)]">
                {t('board.shelf.none', { query: query.trim() })}
              </p>
            ) : null}
          </>
        )}
      </div>
    </nav>
  );
}

function Group({
  title,
  count,
  testId,
  empty,
  entries,
  selectedId,
  onSelect,
}: {
  title: string;
  count: number;
  testId: string;
  empty: string | null;
  entries: readonly ChatAgentEntry[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  if (entries.length === 0 && empty === null) return null;
  return (
    <section data-testid={testId} aria-label={title} className="pt-2 first:pt-0">
      <h3 className="flex items-baseline gap-1.5 px-2.5 pt-2 pb-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">
        {title}
        <span className="tabular-nums text-[color:var(--color-text-quaternary)]">{count}</span>
      </h3>
      {entries.length === 0 ? (
        <p className="px-2.5 pb-2 text-label leading-label text-[color:var(--color-text-quaternary)]">{empty}</p>
      ) : (
        <ul className="grid gap-px">
          {entries.map((entry) => (
            <li key={entry.id}>
              <AgentRow entry={entry} selected={entry.id === selectedId} onSelect={() => onSelect(entry.id)} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function AgentRow({ entry, selected, onSelect }: { entry: ChatAgentEntry; selected: boolean; onSelect: () => void }) {
  const t = useTranslations('agents.board');
  // The registry writes descriptions in English only; another language shows where the agent stands.
  const description = useLocale() === 'en' ? entry.runtime.description : '';
  const mark = markOf(entry.runtime, entry.client);
  const absent = entry.lane.state === 'install';
  return (
    <RowButton
      size="lg"
      active={selected}
      hoverSurface="lift"
      hoverInk="strong"
      aria-current={selected || undefined}
      data-testid={`agents-chat-row-${entry.id}`}
      data-runtime-row-state={entry.runtime.state}
      onClick={onSelect}
      className="w-full justify-start gap-3 text-left"
    >
      <span className={cn('flex transition-opacity', absent && !selected && 'opacity-55 grayscale')}>
        <VendorMark src={mark.icon} ink={mark.ink} />
      </span>
      <span className="grid min-w-0 flex-1">
        <span className="truncate text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{entry.label}</span>
        {/* An agent to install says what it is; one on this computer, where it stands. */}
        {absent && description ? (
          <span className="truncate text-label leading-label text-[color:var(--color-text-tertiary)]">{description}</span>
        ) : (
          <span className="flex min-w-0 items-center gap-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">
            <PathMark state={entry.lane.state} />
            <span className="truncate">{t(`chat.${entry.lane.reason}`)}</span>
          </span>
        )}
      </span>
    </RowButton>
  );
}
