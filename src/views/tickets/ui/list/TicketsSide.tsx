import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { RowRead, TicketsListOutput } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import type { TicketsSearch } from '@/shared/lib/navigation/screen-searches';
import { scrollEdgeMask, useScrollEdges } from '@/shared/lib/overlays/use-scroll-edges';
import { useTicketSearch } from '@/shared/lib/tickets/use-ticket-search';
import { CloseButton, IconButton } from '@/shared/ui';
import { TextPress } from '@/shared/ui/controls/text-press';
import { Input } from '@/shared/ui/fields/input';

import { ticketGroups, type TicketGroup } from '../../model/ticket-groups';
import type { TicketWords } from '../use-ticket-words';
import { ListFoot, LiveTicketList, TicketList } from './TicketList';

const SAYS = 'px-5.25 text-body leading-body text-[color:var(--color-text-tertiary)]';
const NEW = 'flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-card px-3.25 text-left text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] outline-none transition-[background-color,translate] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';

interface TicketsSideProps {
  root: string;
  list: Extract<TicketsListOutput, { kind: 'read' }>;
  groups: readonly TicketGroup[];
  opened: string | null;
  view: TicketsSearch['view'];
  isStale: boolean;
  nowMs: number;
  questionOf: (read: RowRead) => string | null;
  words: TicketWords;
  onOpen: (to: TicketsSearch) => void;
}

/** The list beside the page: a new ticket and the search above it, and what is no ticket below. */
export function TicketsSide({ root, list, groups, opened, view, isStale, nowMs, questionOf, words, onOpen }: TicketsSideProps) {
  const t = useTranslations('tickets');
  const [text, setText] = useState<string | null>(null);
  const focus = useFocusIntent();
  const closeSearch = () => {
    setText(null);
    focus.focus('find');
  };
  const search = useTicketSearch(root, text ?? '');
  const isSearching = text !== null && text.trim() !== '';
  const found = useMemo(() => (search.rows ? ticketGroups(search.rows, nowMs) : null), [search.rows, nowMs]);
  const listRef = useRef<HTMLDivElement>(null);
  const edges = useScrollEdges(listRef);
  // The opened row is brought to where it is seen once, not each time the list is read again.
  useEffect(() => {
    listRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [opened, isSearching]);
  const foot = [
    { testId: 'tickets-without', name: t('withoutTicket'), count: list.withoutTicket.length, isOpened: view === 'without-ticket', onOpen: () => onOpen({ view: 'without-ticket' }) },
    { testId: 'tickets-left-again', name: t('leftAgain'), count: list.keeps.groups.length, isOpened: view === 'left-again', onOpen: () => onOpen({ view: 'left-again' }) },
  ].filter(({ count, isOpened }) => count > 0 || isOpened);
  const rows = { opened, questionOf, words, onOpen: (ticket: string) => onOpen({ ticket }) };
  return (
    <>
      <div className="flex flex-none gap-2 pb-1 pl-2 pr-2.5 pt-3">
        {text === null ? (
          <>
            <button type="button" data-row data-testid="tickets-new" aria-current={view === 'new' || undefined} onClick={() => onOpen({ view: 'new' })} className={cn(NEW, view === 'new' ? '-mr-2.5 rounded-r-none bg-[color:var(--color-elevated)]' : 'bg-[color:var(--color-overlay-2)] shadow-[inset_0_1px_0_var(--color-overlay-2)] hover:bg-[color:var(--color-overlay-3)] active:translate-y-px motion-reduce:translate-none')}>
              <Plus aria-hidden size={16} />
              <span className="truncate">{t('new')}</span>
            </button>
            {view === 'new' ? null : <IconButton ref={focus.target('find')} size="lg" label={t('find')} title={t('find')} data-testid="tickets-find" onClick={() => setText('')} className="size-10"><Search aria-hidden size={16} /></IconButton>}
          </>
        ) : (
          <div className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] pl-3 pr-1 focus-within:border-[color:var(--color-indigo-focus-ring)]">
            <Search aria-hidden size={16} className="flex-none text-[color:var(--color-text-tertiary)]" />
            <Input
              data-testid="tickets-find-words"
              frame="bare"
              autoFocus
              className="min-w-0 flex-1"
              aria-label={t('find')}
              placeholder={t('findHint')}
              value={text}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Escape' || isImeComposing(event)) return;
                event.preventDefault();
                event.stopPropagation();
                closeSearch();
              }}
            />
            <CloseButton label={t('findClose')} onClick={closeSearch} />
          </div>
        )}
      </div>
      <div ref={listRef} data-testid="tickets-rows" style={scrollEdgeMask(edges)} className="min-h-0 flex-1 scroll-py-9 overflow-y-auto overscroll-contain pb-5 [scrollbar-width:none]">
        {isStale ? <p role="status" data-testid="tickets-stale" className={cn(SAYS, 'pt-3')}>{t('stale')}</p> : null}
        {!isSearching ? <LiveTicketList groups={groups} {...rows} /> : found ? <TicketList groups={found} {...rows} /> : null}
        {isSearching ? (
          <p role="status" data-testid="tickets-found" className={cn(SAYS, 'pt-4')}>
            {search.hasFailed ? t('findFailed') : search.rows?.length === 0 && !search.isStillReading ? t('findNone') : search.isStillReading ? t('findGoesOn') : null}
            {search.hasMore ? <TextPress onClick={search.readMore}>{t('findMore')}</TextPress> : null}
          </p>
        ) : list.older > 0 ? (
          <p className={cn(SAYS, 'pt-4')}>{t('older', { count: list.older })}</p>
        ) : null}
      </div>
      {foot.length > 0 ? <ListFoot rows={foot} /> : null}
    </>
  );
}
