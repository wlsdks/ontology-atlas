import { Building2 } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { ChartSeat } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { isLit, samePress } from '../../model/chart-press';
import type { ChartRoom } from '../../model/chart-rooms';
import { seatCellState, type SeatCellState } from '../../model/chart-folding';
import { DIMMED, FADE, HATCH, ROOM_GRID, TILE_GRID, useChartPress } from './chart-press-context';
import { HoldingMarks } from './HoldingMarks';
import { SeatTile, useEndedWords } from './SeatTile';
import { StanceMark } from './StanceMark';

/** Folding: whether this chart folds, and the one room open. */
export interface RoomFolding {
  folded: boolean;
  openRoom: string | null;
}

const CELL: Record<SeatCellState, string> = {
  plain: 'bg-[color:var(--color-text-quaternary)]',
  decides: 'bg-[color:var(--color-text-primary)]',
  // A notch cut from the top right corner, so the state reads without its colour.
  differs: 'bg-[color:var(--color-organization-tension)] [clip-path:polygon(0_0,60%_0,100%_45%,100%_100%,0_100%)]',
  noHolder: 'border border-dashed border-[color:var(--color-text-tertiary)]',
  ended: cn('border border-[color:var(--color-border-strong)]', HATCH),
};

/** One small cell per seat of a folded room. */
function SeatCells({ seats }: { seats: readonly ChartSeat[] }) {
  return (
    <span aria-hidden className="flex flex-wrap gap-1">
      {seats.map((seat) => (
        <span key={seat.slug} data-seat-cell={seatCellState(seat)} className={cn('h-2 w-3.5 rounded-micro', CELL[seatCellState(seat)])} />
      ))}
    </span>
  );
}

/** A room's own counts on its header: differing holdings by the differ sign, past due by its dot. */
function RoomCounts({ differ, pastDue }: { differ: number; pastDue: number }) {
  const t = useTranslations('organization');
  return (
    <>
      {differ > 0 ? (
        <span role="img" aria-label={`${t('chart.legend.differs')} ${differ}`} className="inline-flex flex-none items-center gap-0.5 text-caption leading-caption tabular-nums text-[color:var(--color-organization-tension)]">
          <span aria-hidden className="font-[var(--font-weight-strong)]">≠</span>
          <span aria-hidden>{differ}</span>
        </span>
      ) : null}
      {pastDue > 0 ? (
        <span role="img" aria-label={`${t('chart.legend.pastDue')} ${pastDue}`} className="inline-flex flex-none items-center gap-1 text-caption leading-caption tabular-nums text-[color:var(--color-organization-past-due)]">
          <span aria-hidden className="size-1.5 rounded-full bg-[color:var(--color-organization-past-due)]" />
          <span aria-hidden>{pastDue}</span>
        </span>
      ) : null}
    </>
  );
}

/**
 * A room: its header (name, the marks of what the unit holds) and inside it the seats at its desks,
 * then the rooms inside it. Folded, a room with seats is one strip of cells under its header, and
 * pressing it opens it in place. An ended room is hatched with its name struck and the date.
 */
export function RoomBlock({ room, depth, folding }: { room: ChartRoom; depth: number; folding: RoomFolding }) {
  const t = useTranslations('organization');
  const endedWords = useEndedWords();
  const { light, press } = useChartPress();
  const { unit } = room;
  const roomPress = { kind: 'room', slug: unit.slug } as const;
  const pressed = samePress(light?.press ?? null, roomPress);
  const stance = light?.stances.get(unit.slug);
  const holder = light?.holders.get(unit.slug);
  const lit = isLit(light, unit.slug);
  const folded = folding.folded && room.seats.length > 0 && folding.openRoom !== unit.slug;
  const seatCount = folding.folded ? room.seatCount : 0;
  const ended = unit.ended !== null;

  const name = [
    unit.title,
    ...(ended ? [endedWords(unit.ended!)] : []),
    ...(seatCount > 0 ? [t('chart.seats', { count: seatCount })] : []),
    ...(folding.folded && unit.differ > 0 ? [`${t('chart.legend.differs')} ${unit.differ}`] : []),
    ...(folding.folded && unit.pastDue > 0 ? [`${t('chart.legend.pastDue')} ${unit.pastDue}`] : []),
  ].join(' · ');

  return (
    <div
      role="group"
      data-testid="organization-chart-room"
      data-chart-place={unit.slug}
      data-chart-anchor={`place:${unit.slug}`}
      data-folded={folded || undefined}
      data-pressed={pressed || undefined}
      aria-label={unit.title}
      className={cn(
        'relative flex min-w-0 break-inside-avoid flex-col gap-2 border',
        // The one open room of a folded chart takes the whole row of the room it stands in.
        folding.folded && folding.openRoom === unit.slug && 'col-span-full',
        depth === 0 ? 'rounded-panel border-[color:var(--color-border-strong)] p-3' : 'rounded-card border-[color:var(--color-border-soft)] p-2.5',
        // A floor of a thousand rooms: a room out of view skips its style, layout and paint, so a
        // press restyles only the rooms in view. `auto` keeps a room's last drawn height.
        '[content-visibility:auto] [contain-intrinsic-size:auto_4rem]',
        'bg-[color:var(--color-overlay-1)]',
        ended && cn('border-dashed', HATCH),
        pressed && 'outline-2 outline-offset-1 outline-[color:var(--color-text-primary)] outline-solid',
        holder === 'standing' && 'outline-1 outline-offset-1 outline-[color:var(--color-text-secondary)] outline-solid',
        holder === 'paperOnly' && 'outline-2 outline-offset-1 outline-[color:var(--color-text-tertiary)] outline-dotted',
        stance?.stance === 'wantsPulling' && 'outline-2 outline-offset-1 outline-[color:var(--color-organization-tension)] outline-solid',
      )}
    >
      <div data-lit={light ? lit : undefined} className={cn('flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1', FADE, !lit && DIMMED)}>
        <button
          type="button"
          data-chart-item
          data-testid="organization-chart-room-press"
          aria-pressed={folded ? undefined : pressed}
          aria-expanded={folding.folded && room.seats.length > 0 ? !folded : undefined}
          aria-label={name}
          onClick={() => press(roomPress)}
          className={cn(
            '-mx-1 flex min-w-0 items-center gap-1.5 rounded-chip px-1 py-0.5 text-left hover:bg-[color:var(--color-overlay-2)]',
            // An ended unit's date wraps under its name instead of cutting the name short.
            ended && 'flex-wrap gap-y-0',
            folded && 'flex-1',
          )}
        >
          <Building2 size={12} strokeWidth={1.75} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />
          <span className={cn('min-w-0 truncate text-label leading-label font-[var(--font-weight-strong)] text-[color:var(--color-text-secondary)]', ended && 'text-[color:var(--color-text-tertiary)] line-through')}>
            {unit.title}
          </span>{' '}
          {unit.partOfDiffers ? <span aria-hidden className="flex-none text-caption leading-caption font-[var(--font-weight-strong)] text-[color:var(--color-organization-tension)]">≠</span> : null}
          {ended ? <span className="flex-none text-caption leading-caption text-[color:var(--color-text-tertiary)]">{endedWords(unit.ended!)}</span> : null}
          {seatCount > 0 ? (
            <span aria-hidden className="ml-auto flex flex-none items-center gap-2 pl-2">
              <span className="text-caption leading-caption tabular-nums text-[color:var(--color-text-tertiary)]">{t('chart.seats', { count: seatCount })}</span>
              <RoomCounts differ={unit.differ} pastDue={unit.pastDue} />
            </span>
          ) : null}
        </button>
        {!folded ? <HoldingMarks place={unit.slug} holds={unit.holds} placePress={roomPress} /> : null}
        {stance ? <StanceMark mark={stance} /> : null}
      </div>
      {folded ? (
        <div className={cn(FADE, !lit && DIMMED)}>
          <SeatCells seats={room.seats} />
        </div>
      ) : room.seats.length > 0 ? (
        <div className={TILE_GRID}>
          {room.seats.map((seat) => <SeatTile key={seat.slug} seat={seat} />)}
        </div>
      ) : null}
      {room.rooms.length > 0 ? (
        <div className={ROOM_GRID}>
          {room.rooms.map((inner) => <RoomBlock key={inner.unit.slug} room={inner} depth={depth + 1} folding={folding} />)}
        </div>
      ) : null}
    </div>
  );
}
