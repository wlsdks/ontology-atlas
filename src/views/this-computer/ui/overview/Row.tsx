import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { NOTHING, readsOneOrMore, type Uses } from '@/widgets/work-monitor';

/** Every row and heading on one set of columns, so that each bar begins on the same line. */
export const COLUMNS = 'grid grid-cols-[230px_minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1.6fr)_72px] items-center gap-x-4 min-[1200px]:grid-cols-[300px_minmax(0,1fr)_minmax(0,1.55fr)_minmax(0,1.55fr)_84px] min-[1200px]:gap-x-7';
export const FOCUS = 'outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
const EMPHASIS = 'font-[var(--font-weight-emphasis)]';
export const PROGRAM_INK = 'var(--work-unheld)';
export const TOGETHER_INK = 'var(--work-unheld-body)';

function Figure({ value, unit, isSum = false }: { value: number; unit: string; isSum?: boolean }) {
  return (
    <span data-testid="computer-figure" className={cn('w-10.5 flex-none text-right', isSum || readsOneOrMore(value) ? cn(EMPHASIS, 'text-[color:var(--color-text-primary)]') : 'text-[color:var(--color-text-tertiary)]')}>
      {value.toFixed(1)}
      <span className="sr-only"> {unit}</span>
    </span>
  );
}

/** Nothing stands for an amount that was not read, and no bar for one that reads 0.0. */
function Amount({ of, value, share, reach, ink }: { of: 'cores' | 'gb'; value: number | null; share: number | null; reach: number; ink: string }) {
  const t = useTranslations('workStatus.resources');
  return (
    <span className="flex min-w-0 items-center gap-3">
      {value === null ? null : <Figure value={value} unit={t(of)} />}
      <span className="flex min-w-0 flex-1">
        {value === null || share === null || value < NOTHING ? null : <i aria-hidden data-testid={`computer-row-${of}`} className="motion-bar-grow block h-3.5 min-w-0.5 rounded-micro" style={{ width: `${Math.min(1, share / reach) * 100}%`, background: ink }} />}
      </span>
    </span>
  );
}

export const Amounts = ({ uses, reach, ink }: { uses: Uses | null; reach: number; ink: string }) => (
  <>
    <Amount of="cores" value={uses?.cores ?? null} share={uses?.coresShare ?? null} reach={reach} ink={ink} />
    <Amount of="gb" value={uses?.gb ?? null} share={uses?.gbShare ?? null} reach={reach} ink={ink} />
  </>
);

/** A group's name and what its rows hold together; the first one also says what each column counts. */
export function GroupHead({ id, name, sum, isFirst }: { id: string; name: string; sum: Uses; isFirst: boolean }) {
  const t = useTranslations('workStatus.resources');
  const column = (of: 'cores' | 'gb', words: string) => (
    <span className="flex min-w-0 items-center gap-3 whitespace-nowrap">
      {sum[of] === null ? <span className="w-10.5 flex-none" /> : <Figure isSum value={sum[of]} unit={t(of)} />}
      {isFirst ? <span className={sum[of] === null ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)]'}>{words}</span> : null}
    </span>
  );
  return (
    <div data-testid="computer-group" data-glide={id} className={cn(COLUMNS, 'relative h-8', !isFirst && 'mt-3')}>
      <h2 className={cn('truncate text-body-lg text-[color:var(--color-text-primary)]', EMPHASIS)}>{name}</h2>
      <span />
      {column('cores', t(sum.cores === null ? 'measuringCpu' : 'cpuCores'))}
      {column('gb', t('memoryGb'))}
    </div>
  );
}

export interface RowProps {
  id: string;
  size: 'session' | 'program' | 'part';
  sign?: ReactNode;
  name: ReactNode;
  does?: ReactNode;
  uses: Uses | null;
  reach: number;
  ink: string;
  action?: ReactNode;
  /** What of the bars above it lights up while the pointer or the keyboard is on it. */
  lights: string;
  onLight: (key: string | null) => void;
  /** It moves with its own group and not by itself. */
  isStill?: boolean;
  testId: string;
}

const HEIGHT = { session: 'h-10', program: 'h-8', part: 'h-7' } as const;

export function Row({ id, size, sign, name, does, uses, reach, ink, action, lights, onLight, isStill = false, testId }: RowProps) {
  const isPart = size === 'part';
  return (
    <div data-testid={testId} data-row={id} data-glide={isStill ? undefined : id}
      onPointerEnter={() => onLight(lights)} onPointerLeave={() => onLight(null)} onFocus={() => onLight(lights)} onBlur={() => onLight(null)}
      className={cn(COLUMNS, HEIGHT[size], 'group/row relative -mx-2.5 rounded-chip px-2.5 transition-colors duration-[var(--motion-fast)] hover:bg-[color:var(--color-overlay-1)] focus-within:bg-[color:var(--color-overlay-1)]')}>
      <span className="flex min-w-0 items-center gap-2.5">
        <span className="grid w-6 flex-none place-items-center">{sign}</span>
        <span className={cn('min-w-0 flex-1', isPart ? 'text-[color:var(--color-text-tertiary)]' : 'text-[color:var(--color-text-primary)]', size === 'session' && EMPHASIS)}>{name}</span>
      </span>
      <span className="min-w-0 truncate text-[color:var(--color-text-tertiary)]">{does}</span>
      <Amounts uses={uses} reach={reach} ink={ink} />
      <span className="flex justify-end">{action}</span>
    </div>
  );
}
