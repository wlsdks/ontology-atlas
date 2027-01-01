import { useEffect, useMemo, useRef, useState, type MouseEvent, type MouseEventHandler } from 'react';
import { Plus, Search } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { topologyFocusAddress } from '@/entities/project';
import type { AskedMap, RowRead, TicketsListOutput } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import type { TicketsSearch } from '@/shared/lib/navigation/screen-searches';
import { scrollEdgeMask, useScrollEdges } from '@/shared/lib/overlays/use-scroll-edges';
import { useDelayedVisible } from '@/shared/lib/render-timing/use-presence';
import { useOlderTickets } from '@/shared/lib/tickets/use-older-tickets';
import type { TicketPages } from '@/shared/lib/tickets/use-ticket-pages';
import { useTicketSearch } from '@/shared/lib/tickets/use-ticket-search';
import { CloseButton, IconButton } from '@/shared/ui';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { ONE_WALK } from '@/shared/ui/controls/row-list';
import { TextPress, textPressClass } from '@/shared/ui/controls/text-press';
import { Input } from '@/shared/ui/fields/input';
import { Tooltip } from '@/shared/ui/hints/tooltip';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { ticketGroups, withOlder, type TicketGroup } from '../../model/ticket-groups';
import type { TicketWords } from '../use-ticket-words';
import { LIST_SAYS, ListFoot, LiveTicketList, TicketList } from './TicketList';

const NEW = 'flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-card px-3.25 text-left text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] outline-none transition-[background-color,translate] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';

/** What stands where the search field does: the list then holds only what it says. */
const BOX = 'flex h-10 min-w-0 flex-1 items-center gap-2 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] pl-3 pr-1';

/** The tickets about one concept, which the list holds instead of all. */
export interface PlaceShown {
  concept: string;
  search: TicketPages;
  /** `null` until the first answer. */
  groups: readonly TicketGroup[] | null;
  onClose: () => void;
}

interface TicketsSideProps {
  place: PlaceShown | null;
  root: string;
  map: AskedMap | null;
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

/** The first search after the app starts reads every ticket. */
const SAID_AFTER_MS = 200;

/** The list beside the page: a new ticket and the search above it, and what is no ticket below. */
export function TicketsSide({ place, root, map, list, groups, opened, view, isStale, nowMs, questionOf, words, onOpen }: TicketsSideProps) {
  const t = useTranslations('tickets');
  const [text, setText] = useState<string | null>(null);
  const [isOlderAsked, setOlderAsked] = useState(false);
  const older = useOlderTickets(root, isOlderAsked && list.older > 0, list.stamp);
  const liveGroups = useMemo(() => (older.rows ? withOlder(list.rows, older.rows, nowMs) : groups), [older.rows, list.rows, groups, nowMs]);
  const focus = useFocusIntent();
  const listRef = useRef<HTMLDivElement>(null);
  /** The press goes with the last of them, and its focus to the first row it brought. */
  const readOlder = ({ currentTarget: press }: MouseEvent<HTMLElement>) => {
    const rowsNow = () => listRef.current?.querySelectorAll<HTMLElement>('[data-row]') ?? [];
    const before = rowsNow().length;
    focus.step(() => {
      if (press.isConnected) return false;
      const now = rowsNow();
      (now[before] ?? now[now.length - 1])?.focus({ preventScroll: true });
      return true;
    });
    if (older.rows === null) setOlderAsked(true);
    else older.readMore();
  };
  const openSearch = () => {
    setText('');
    setOlderAsked(true);
  };
  const closeSearch = () => {
    setText(null);
    focus.focus('find');
  };
  const closePlace = () => {
    setText(null);
    place?.onClose();
    focus.focus('find');
  };
  const typed = useTicketSearch(root, place ? '' : (text ?? ''), map);
  const isSearching = place !== null || (text !== null && text.trim() !== '');
  const typedGroups = useMemo(() => (typed.rows ? ticketGroups(typed.rows, nowMs) : null), [typed.rows, nowMs]);
  const search = place?.search ?? typed;
  const found = place ? place.groups : typedGroups;
  const none = place ? t('place.none') : t('findNone');
  const isLate = useDelayedVisible(isSearching && search.rows === null && !search.hasFailed, SAID_AFTER_MS);
  const edges = useScrollEdges(listRef);
  // The opened row is brought to where it is seen once, not each time the list is read again.
  useEffect(() => {
    listRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [opened, isSearching, place?.concept]);
  const foot = [
    { testId: 'tickets-without', name: t('withoutTicket'), count: list.withoutTicket.length, isOpened: view === 'without-ticket', onOpen: () => onOpen({ view: 'without-ticket' }) },
  ].filter(({ count, isOpened }) => count > 0 || isOpened);
  const rows = { opened, questionOf, words, onOpen: (ticket: string) => onOpen({ ticket }) };
  return (
    <>
      <div className="flex flex-none gap-2 pb-1 pl-2 pr-2.5 pt-3">
        {place ? <PlaceBox concept={place.concept} words={words} onClose={closePlace} /> : text === null ? (
          <>
            <button type="button" data-row data-testid="tickets-new" aria-current={view === 'new' || undefined} onClick={() => onOpen({ view: 'new' })} className={cn(NEW, view === 'new' ? 'bg-[color:var(--color-raised)]' : 'bg-[color:var(--color-overlay-2)] shadow-[inset_0_1px_0_var(--color-overlay-2)] hover:bg-[color:var(--color-overlay-3)] active:translate-y-px motion-reduce:translate-none')}>
              <Plus aria-hidden size={16} />
              <span className="truncate">{t('new')}</span>
            </button>
            {view === 'new' ? null : <IconButton ref={focus.target('find')} size="lg" label={t('find')} title={t('find')} data-testid="tickets-find" onClick={openSearch} className="size-10"><Search aria-hidden size={16} /></IconButton>}
          </>
        ) : (
          <div className={cn(BOX, 'focus-within:border-[color:var(--color-indigo-focus-ring)]')}>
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
      <div ref={listRef} {...ONE_WALK} data-testid="tickets-rows" style={scrollEdgeMask(edges)} className="min-h-0 flex-1 scroll-py-9 overflow-y-auto overscroll-contain pb-5 [scrollbar-width:none]">
        {isStale ? <p role="status" data-testid="tickets-stale" className={cn(LIST_SAYS, 'pt-3')}>{t('stale')}</p> : null}
        {!isSearching ? <LiveTicketList groups={liveGroups} {...rows} after={list.older > 0 ? <OlderLine older={isOlderAsked ? older : null} count={list.older} onMore={readOlder} /> : null} /> : found ? <TicketList groups={found} {...rows} /> : null}
        {isSearching ? (
          <p role="status" data-testid="tickets-found" className={cn(LIST_SAYS, 'pt-4')}>
            {search.hasFailed ? t(place ? 'place.failed' : 'findFailed') : search.rows?.length === 0 && !search.isStillReading ? none : search.isStillReading || isLate ? t('findGoesOn') : null}
            {search.hasMore ? <TextPress onClick={search.readMore}>{t('findMore')}</TextPress> : null}
          </p>
        ) : null}
      </div>
      {foot.length > 0 ? <ListFoot rows={foot} /> : null}
    </>
  );
}

/** Under the last row: the press that brings the older tickets, fifty at a time, and what there is to say of them. */
function OlderLine({ older, count, onMore }: { older: TicketPages | null; count: number; onMore: MouseEventHandler<HTMLButtonElement> }) {
  const t = useTranslations('tickets');
  const isFirst = older === null || older.rows === null;
  const says = older?.hasFailed ? t('place.failed') : older?.isStillReading ? t('findGoesOn') : null;
  return (
    <div data-testid="tickets-older">
      {isFirst || older.hasMore ? (
        <TextPress data-testid="tickets-older-show" busy={older !== null && isFirst} onClick={onMore}>{isFirst ? t('older', { count }) : t('findMore')}</TextPress>
      ) : null}
      <p role="status">{says}</p>
    </div>
  );
}

/** The concept whose tickets the list holds: its name leads to the map, and the cross brings the rest back. */
function PlaceBox({ concept, words, onClose }: { concept: string; words: TicketWords; onClose: () => void }) {
  const t = useTranslations('tickets');
  const place = { kind: 'concept', concept } as const;
  const name = words.place(place);
  return (
    <div data-testid="tickets-place" className={BOX}>
      <span className="flex min-w-0 flex-1">
        {words.isOnMap(place) ? (
          <Tooltip side="bottom" align="start" description={t('place.map')} content={<><span className="block">{name}</span><span className="block text-[color:var(--color-text-tertiary)]">{t('place.map')}</span></>}>
            <Link {...topologyFocusAddress(concept)} data-testid="tickets-place-map" className={textPressClass({ lead: true, className: 'group min-w-0 shrink gap-2' })}>
              <AtlasIcon name="map" size={ICON_SIZE.lg} className="flex-none text-[color:var(--color-text-tertiary)] transition-colors group-hover:text-[color:var(--color-text-primary)]" />
              <span className="min-w-0 truncate">{name}</span>
            </Link>
          </Tooltip>
        ) : <span title={name} className="min-w-0 truncate text-body font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">{name}</span>}
      </span>
      <CloseButton label={t('place.all')} title={t('place.all')} data-testid="tickets-place-all" onClick={onClose} />
    </div>
  );
}
