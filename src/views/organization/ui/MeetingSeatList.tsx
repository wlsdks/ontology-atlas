import { useState } from 'react';
import { Check } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { listboxOptionId } from '@/shared/lib/list-rows/listbox-option-id';
import type { MeetingSeat } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { TypeGlyph } from './type-mark';

const SEAT_LIST_ID = 'organization-seat';

/**
 * Every seat, the room's ticked. One tab stop: Up, Down, Home and End move the active seat, Space
 * ticks it, and a click ticks the seat it lands on. Each seat shows its holder, its unit and how many
 * lines the brief holds for it.
 */
export function MeetingSeatList({ seats, room, labelledBy, onToggle }: {
  seats: readonly MeetingSeat[];
  room: readonly string[];
  /** The id of the heading that names the list. */
  labelledBy: string;
  onToggle: (slug: string) => void;
}) {
  const t = useTranslations('organization');
  const [activeSlug, setActiveSlug] = useState<string | null>(null);
  const active = seats.find((seat) => seat.slug === activeSlug)?.slug ?? seats[0]?.slug ?? null;

  const moveTo = (slug: string | undefined) => {
    if (slug === undefined) return;
    setActiveSlug(slug);
    document.getElementById(listboxOptionId(SEAT_LIST_ID, slug))?.scrollIntoView({ block: 'nearest' });
  };
  const move = (step: number) => {
    const at = active === null ? -1 : seats.findIndex((seat) => seat.slug === active);
    moveTo(seats[Math.min(seats.length - 1, Math.max(0, at + step))]?.slug);
  };

  return (
    <div
      role="listbox"
      tabIndex={0}
      aria-multiselectable
      aria-labelledby={labelledBy}
      aria-activedescendant={active ? listboxOptionId(SEAT_LIST_ID, active) : undefined}
      data-testid="organization-seat-list"
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          move(event.key === 'ArrowDown' ? 1 : -1);
        } else if (event.key === 'Home' || event.key === 'End') {
          event.preventDefault();
          moveTo(event.key === 'Home' ? seats[0]?.slug : seats.at(-1)?.slug);
        } else if (event.key === ' ' && active) {
          event.preventDefault();
          onToggle(active);
        }
      }}
      className={cn(
        'group/seat-list flex min-w-0 flex-col gap-1 rounded-chip focus-visible:outline-hidden',
        // Focus shows on the active seat; the list shows it only while it has none.
        active === null && 'focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
      )}
    >
      {seats.map((seat) => {
        const ticked = room.includes(seat.slug);
        return (
          <div
            key={seat.slug}
            id={listboxOptionId(SEAT_LIST_ID, seat.slug)}
            role="option"
            aria-selected={ticked}
            data-testid="organization-seat"
            data-slug={seat.slug}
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
                  <TypeGlyph type="unit" />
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
  );
}
