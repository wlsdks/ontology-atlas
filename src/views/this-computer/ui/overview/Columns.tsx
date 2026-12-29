import type { ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';
import type { OutsideProgram } from '@/shared/lib/work-status/tauri-work-status';
import { AppPicture, useAppIcon } from '@/shared/ui/app-icon/app-icon';

import { NOTHING, type Pair } from '../../model/glance';
import { FULL } from '../../model/glance-layout';
import { askProgramIcon, useProgramName } from './program-name';

/** One slide per reading: every place, width and height of the lower part. */
export const SLIDE = 'transition-[left,top,width,height] duration-[var(--motion-slow)] ease-[var(--motion-ease)] motion-reduce:transition-none';
export const PRESS = 'outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
const FIGURE_ROOM = 22;
/** What hangs under the ground of a column: its icon or its name. */
const UNDER = 47;

export interface Inks {
  cores: string;
  gb: string;
}
export const OUTSIDE_INKS: Inks = { cores: 'var(--color-text-secondary)', gb: 'var(--work-unheld-body)' };

/** The line a row of columns stands on. */
export const Ground = ({ left, top, width, ink }: { left: number; top: number; width: number; ink: string }) => (
  <i aria-hidden className={cn('absolute h-0.75', SLIDE)} style={{ left, top, width, background: ink }} />
);

function Bar({ of, amount, bar, full, ink }: { of: 'cores' | 'gb'; amount: number; bar: number; full: number; ink: string }) {
  if (amount < NOTHING) return null;
  return (
    <span data-testid={`computer-column-${of}`} className={cn('absolute rounded-t-micro', SLIDE)} style={{ bottom: UNDER, width: bar, height: (amount / FULL[of]) * full, background: ink, ...(of === 'cores' ? { right: 'calc(50% + 1px)' } : { left: 'calc(50% + 1px)' }) }}>
      <b className={cn('absolute -top-[22px] left-1/2 -translate-x-1/2 font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]', amount < 1 && 'opacity-0 transition-opacity duration-[var(--motion-fast)] group-hover/column:opacity-100 group-focus-visible/column:opacity-100')}>
        {amount.toFixed(1)}
      </b>
    </span>
  );
}

export interface ColumnProps {
  id: string;
  left: number;
  width: number;
  bar: number;
  ground: number;
  full: number;
  uses: Pair;
  inks: Inks;
  /** What it is and what it uses, in one line. */
  says: string;
  onPress?: () => void;
  children: ReactNode;
}

/** CPU and memory side by side, both as the same share of one height, over what they are of. */
export function Column({ id, left, width, bar, ground, full, uses, inks, says, onPress, children }: ColumnProps) {
  const highest = Math.max(uses.cores / FULL.cores, uses.gb / FULL.gb) * full + FIGURE_ROOM;
  const shared = {
    'data-testid': 'computer-column', 'data-column': id, title: says,
    className: cn('group/column absolute block text-center', SLIDE, onPress && 'rounded-chip', onPress && PRESS),
    style: { left, width, top: ground - highest, height: highest + UNDER },
  };
  const drawn = (
    <>
      <Bar of="cores" amount={uses.cores} bar={bar} full={full} ink={inks.cores} />
      <Bar of="gb" amount={uses.gb} bar={bar} full={full} ink={inks.gb} />
      <span className="absolute inset-x-0 bottom-0 flex h-9 items-center justify-center gap-1.5 px-1">{children}</span>
    </>
  );
  return onPress ? <button type="button" aria-label={says} onClick={onPress} {...shared}>{drawn}</button> : <div {...shared}>{drawn}</div>;
}

/** The app's icon, or the program's plain name where it is no app's. */
export function ProgramIcon({ program }: { program: OutsideProgram }) {
  const png = useAppIcon(program.app, askProgramIcon);
  const nameOf = useProgramName();
  if (png === undefined) return null;
  return png === null ? <span className="truncate">{nameOf(program)}</span> : <AppPicture png={png} className="size-9" />;
}
