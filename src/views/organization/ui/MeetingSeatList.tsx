import { useEffect, useMemo, useState } from 'react';
import { Check, ListFilter } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { listboxOptionId } from '@/shared/lib/list-rows/listbox-option-id';
import { useWindowedRows } from '@/shared/lib/list-rows/use-windowed-rows';
import type { MeetingSeat } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { Input } from '@/shared/ui/fields/input';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { findSeats } from '../model/find-seats';
import { OrganizationTypeGlyph } from '@/shared/ui/marks/organization-type-glyph';

const SEAT_LIST_ID = 'organization-seat';
/** A seat's height before it is measured: its title line and its unit line. */
const SEAT_ESTIMATE_PX = 56;

/**
 * Every seat, the room's ticked, under a find that matches a seat's title, holder and unit and keeps
 * the ticked seats first. The list is one tab stop: Up, Down, Home and End move the active seat,
 * Space ticks it, and a click ticks the seat it lands on. Only the seats near the view are in the
 * page, so a folder of thousands of seats stays a few dozen rows. `scrollerClassName` makes the
 * list's own box the scroller where the column is fixed in height.
 */
export function MeetingSeatList({ seats, room, labelledBy, scrollerClassName, onToggle }: {
  seats: readonly MeetingSeat[];
  room: readonly string[];
  /** The id of the heading that names the list. */
  labelledBy: string;
  scrollerClassName?: string;
  onToggle: (slug: string) => void;
}) {
  const t = useTranslations('organization');
  const [find, setFind] = useState('');
  const shown = useMemo(() => findSeats(seats, room, find), [find, room, seats]);
  const indexOfSlug = useMemo(() => new Map(shown.map((seat, index) => [seat.slug, index])), [shown]);
  const nothingFound = find.trim() !== '' && shown.every((seat) => room.includes(seat.slug));
  const [activeSlug, setActiveSlug] = useState<string | null>(null);
  const active = (activeSlug !== null && indexOfSlug.has(activeSlug) ? activeSlug : shown[0]?.slug) ?? null;
  const [range, listRef, scrollToRow] = useWindowedRows<HTMLDivElement>({ count: shown.length, estimate: SEAT_ESTIMATE_PX, initialRows: 24 });

  // A new find starts its list at the top.
  useEffect(() => {
    if (find !== '') scrollToRow(0);
  }, [find, scrollToRow]);

  const moveTo = (slug: string | undefined) => {
    if (slug === undefined) return;
    setActiveSlug(slug);
    const option = document.getElementById(listboxOptionId(SEAT_LIST_ID, slug));
    if (option) option.scrollIntoView({ block: 'nearest' });
    else scrollToRow(indexOfSlug.get(slug) ?? 0);
  };
  const move = (step: number) => {
    const at = active === null ? -1 : (indexOfSlug.get(active) ?? -1);
    moveTo(shown[Math.min(shown.length - 1, Math.max(0, at + step))]?.slug);
  };

  const activeIndex = active === null ? undefined : indexOfSlug.get(active);
  const activeRendered = activeIndex !== undefined && activeIndex >= range.start && activeIndex < range.end;

  return (
    <div className="flex min-h-0 min-w-0 flex-col gap-2">
      <div className="atlas-touch-floor mx-2 flex h-8 min-w-0 flex-none items-center gap-1.5 rounded-chip border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] px-2.5 transition-colors focus-within:border-[color:var(--color-indigo-focus-ring)]">
        <ListFilter size={ICON_SIZE.sm} aria-hidden className="flex-none text-[color:var(--color-text-quaternary)]" />
        <Input
          data-testid="organization-seat-find"
          frame="bare"
          type="search"
          className="min-w-0 flex-1"
          aria-label={t('meeting.findSeat')}
          aria-controls={SEAT_LIST_ID}
          placeholder={t('meeting.findSeat')}
          value={find}
          onChange={(event) => setFind(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' && shown.length > 0) {
              event.preventDefault();
              listRef.current?.focus();
            }
          }}
        />
      </div>
      <div className={cn('min-h-0 min-w-0', scrollerClassName)}>
        <div
          ref={listRef}
          id={SEAT_LIST_ID}
          role="listbox"
          tabIndex={shown.length > 0 ? 0 : -1}
          aria-multiselectable
          aria-labelledby={labelledBy}
          aria-activedescendant={active && activeRendered ? listboxOptionId(SEAT_LIST_ID, active) : undefined}
          data-testid="organization-seat-list"
          data-window={`${range.start}-${range.end}`}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              move(event.key === 'ArrowDown' ? 1 : -1);
            } else if (event.key === 'Home' || event.key === 'End') {
              event.preventDefault();
              moveTo(event.key === 'Home' ? shown[0]?.slug : shown.at(-1)?.slug);
            } else if (event.key === ' ' && active) {
              event.preventDefault();
              onToggle(active);
            }
          }}
          style={{ paddingTop: range.before, paddingBottom: range.after }}
          className={cn(
            'group/seat-list flex min-w-0 flex-col gap-1 rounded-chip focus-visible:outline-hidden',
            // Focus shows on the active seat; the list shows it only while that seat is not drawn.
            !activeRendered && 'focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
          )}
        >
          {shown.slice(range.start, range.end).map((seat, offset) => {
            const ticked = room.includes(seat.slug);
            return (
              <div
                key={seat.slug}
                id={listboxOptionId(SEAT_LIST_ID, seat.slug)}
                role="option"
                aria-selected={ticked}
                data-testid="organization-seat"
                data-slug={seat.slug}
                data-row-index={range.start + offset}
                data-active={seat.slug === active || undefined}
                onClick={() => {
                  setActiveSlug(seat.slug);
                  onToggle(seat.slug);
                }}
                className={cn(
                  'flex min-w-0 cursor-default scroll-mt-24 scroll-mb-4 items-start gap-2.5 rounded-chip px-2 py-2 text-body transition-colors',
                  ticked ? 'bg-[color:var(--color-overlay-2)]' : 'hover:bg-[color:var(--color-overlay-1)]',
                  seat.slug === active && 'group-focus-visible/seat-list:ring-2 group-focus-visible/seat-list:ring-inset group-focus-visible/seat-list:ring-[color:var(--color-indigo-focus-ring)]',
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    'mt-0.5 flex size-4 flex-none items-center justify-center rounded-micro border transition-colors',
                    ticked
                      ? 'border-[color:var(--color-text-primary)] bg-[color:var(--color-text-primary)] text-[color:var(--color-canvas)]'
                      : 'border-[color:var(--color-border-strong)]',
                  )}
                >
                  {ticked ? <Check size={12} strokeWidth={2.5} /> : null}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="min-w-0 truncate text-[color:var(--color-text-primary)]">
                    {seat.title || seat.slug}
                    {seat.holder ? <span className="text-[color:var(--color-text-tertiary)]"> · {seat.holder}</span> : null}
                  </span>
                  {seat.unit ? (
                    <span className="flex min-w-0 items-center gap-1.5 text-label text-[color:var(--color-text-tertiary)]">
                      <OrganizationTypeGlyph type="unit" />
                      <span className="min-w-0 truncate">{seat.unit.title}</span>
                    </span>
                  ) : null}
                </span>
                <span
                  role="img"
                  aria-label={t('meeting.seatLines', { count: seat.lines })}
                  title={t('meeting.seatLines', { count: seat.lines })}
                  data-testid="organization-seat-lines"
                  className="flex-none pt-0.5 text-label tabular-nums text-[color:var(--color-text-tertiary)]"
                >
                  {seat.lines}
                </span>
              </div>
            );
          })}
        </div>
        <p role="status" data-testid="organization-seat-none" className={cn('px-2 py-3 text-body text-[color:var(--color-text-tertiary)]', !nothingFound && 'sr-only')}>
          {nothingFound ? t('meeting.noSeatFound') : ''}
        </p>
      </div>
    </div>
  );
}
