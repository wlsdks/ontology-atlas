import { useState } from 'react';
import { AppWindow, Terminal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { OutsideProgram } from '@/shared/lib/work-status/tauri-work-status';
import { AppPicture, useAppIcon } from '@/shared/ui/app-icon/app-icon';

import { keepPlaces, NOTHING, type Pair, type Place, type ProgramFacts } from '../../model/glance';
import { FULL } from '../../model/glance-layout';
import { OUTSIDE_INKS } from './Columns';
import { askProgramIcon, useProgramName } from './program-name';

const ROWS = 20;
const ROW_AT_LEAST = 28;
const MIDDLE = 56;
const HEAD = 66;
const FOOT = 22;
/** Before the memory bar, its figure, the space after it, and the CPU figure. */
const FIXED = 182 + 62 + 28 + 34;
/** Two halves each keep 100 px for their bars. */
const RIGHT_FOR_TWO = 2 * (FIXED + 100) + MIDDLE;
const BAR = 'block h-3.5 flex-none rounded-micro transition-[width] duration-[var(--motion-slow)] ease-[var(--motion-ease)] motion-reduce:transition-none';
const FIGURE = 'flex-none text-right';
const STRONG = 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';

const memoryWords = (gb: number) => (gb >= 1 ? `${gb.toFixed(1)} GB` : `${Math.round(gb * 100) * 10} MB`);

function Sign({ program }: { program: OutsideProgram }) {
  const png = useAppIcon(program.app, askProgramIcon);
  if (png === undefined) return null;
  if (png !== null) return <AppPicture png={png} className="size-5.5" />;
  const Drawn = program.app !== null || program.plain === 'webPage' ? AppWindow : Terminal;
  return <Drawn aria-hidden className="size-4.5" />;
}

function Row({ of, name, uses, height, memory, cores }: { of: OutsideProgram | null; name: string; uses: Pair; height: number; memory: { bar: number; width: number }; cores: { bar: number; width: number } }) {
  return (
    <li data-testid="computer-program" className="flex items-center" style={{ height }}>
      <span className="grid w-5.5 flex-none place-items-center">{of ? <Sign program={of} /> : null}</span>
      <span className="ml-3 w-35 flex-none truncate text-[color:var(--color-text-primary)]" title={name}>{name}</span>
      <span className="ml-2 flex-none" style={{ width: memory.width }}><i aria-hidden className={BAR} style={{ width: Math.max(2, memory.bar), background: OUTSIDE_INKS.gb }} /></span>
      <span className={cn(FIGURE, 'w-15.5', uses.gb >= 0.1 && STRONG)}>{memoryWords(uses.gb)}</span>
      <span className="ml-7 flex-none" style={{ width: cores.width }}>{uses.cores >= NOTHING ? <i aria-hidden className={BAR} style={{ width: Math.max(2, cores.bar), background: OUTSIDE_INKS.cores }} /> : null}</span>
      <span className={cn(FIGURE, 'w-8.5', uses.cores >= NOTHING && STRONG)}>{uses.cores.toFixed(1)}</span>
    </li>
  );
}

/** Every program outside sessions, in the place it had when the list was opened. */
export function ProgramList({ programs, rest, width, height, nowMs }: { programs: readonly ProgramFacts[]; rest: { count: number; uses: Pair } | null; width: number; height: number; nowMs: number }) {
  const t = useTranslations('workStatus');
  const nameOf = useProgramName();
  const [places, setPlaces] = useState<readonly Place[]>([]);
  const next = keepPlaces(places, programs.map(({ key }) => key), Infinity, nowMs);
  if (next.length !== places.length || next.some(({ key, goneMs }, index) => key !== places[index]!.key || goneMs !== places[index]!.goneMs)) setPlaces(next);

  const halves = width < RIGHT_FOR_TWO ? 1 : 2;
  const each = (width - (halves - 1) * MIDDLE) / halves;
  const cores = Math.round((each - FIXED) * 0.52);
  const memory = each - FIXED - cores;
  const all = [...programs.map(({ uses }) => uses), ...(rest ? [rest.uses] : [])];
  // Both keep one share: three cores are as long as 4.9 GB, and the longest of all fills its part.
  const one = Math.max(0.001, ...all.map((uses) => Math.max(uses.cores / FULL.cores / cores, uses.gb / FULL.gb / memory)));
  const rowHeight = Math.max(ROW_AT_LEAST, Math.floor((height - HEAD - FOOT) / ROWS));
  const rows = next.length + (rest ? 1 : 0);
  const perHalf = halves === 1 ? rows : Math.max(ROWS, Math.ceil(rows / 2));
  const drawn = (key: string, of: OutsideProgram | null, name: string, uses: Pair) => (
    <Row key={key} of={of} name={name} uses={uses} height={rowHeight} memory={{ bar: uses.gb / FULL.gb / one, width: memory }} cores={{ bar: uses.cores / FULL.cores / one, width: cores }} />
  );
  const items = [
    ...next.map(({ key }) => {
      const found = programs.find((program) => program.key === key);
      return found ? drawn(key, found.program, nameOf(found.program), found.uses) : <li key={key} aria-hidden style={{ height: rowHeight }} />;
    }),
    ...(rest ? [drawn('rest', null, t('resources.rest', { count: rest.count }), rest.uses)] : []),
  ];
  return (
    <div data-testid="computer-program-list" className="settings-section-in scrollbar-subtle absolute inset-x-0 overflow-y-auto" style={{ top: HEAD, bottom: FOOT }}>
      <div className="flex" style={{ gap: MIDDLE / 2 }}>
        {Array.from({ length: halves }, (_, half) => (
          <ul key={half} className={cn('flex-none', half > 0 && 'border-l border-[color:var(--color-divider)] pl-7')} style={{ width: each + (half > 0 ? MIDDLE / 2 : 0) }}>
            {items.slice(half * perHalf, (half + 1) * perHalf)}
          </ul>
        ))}
      </div>
    </div>
  );
}
