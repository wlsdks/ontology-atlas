import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { NOTHING, readsOneOrMore, type Uses } from '@/widgets/work-monitor';

export const EMPHASIS = 'font-[var(--font-weight-emphasis)]';
export const FOCUS = 'outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';

/** For what a focus shows only to who walks by keyboard: a pointer's press, and the focus given back after it, show nothing. */
export const isWalkedTo = ({ target }: { target: Element }) => target.matches(':focus-visible');

export function Figure({ value, className }: { value: number | null; className?: string }) {
  return (
    <span data-testid="computer-figure" className={cn('text-right text-body-lg leading-body-lg', value !== null && readsOneOrMore(value) ? cn(EMPHASIS, 'text-[color:var(--color-text-primary)]') : 'text-[color:var(--color-text-tertiary)]', className)}>
      {value === null ? '-' : value.toFixed(1)}
    </span>
  );
}

/** Nothing where a session's programs were not read, a dash for cores that are still measured. */
export const Figures = ({ uses }: { uses: Uses | null }) => uses === null ? null : (
  <>
    <Figure value={uses.cores} className="[grid-area:cores]" />
    <Figure value={uses.gb} className="[grid-area:memory]" />
  </>
);

/** The memory of a row on the scale of the heaviest, in the place of its lane. */
export const MemoryBar = ({ gb, most, ink }: { gb: number; most: number; ink: string }) => (
  <span aria-hidden className="relative h-3.5 [grid-area:lane]">
    {gb < NOTHING ? null : <i data-testid="computer-memory-bar" className="absolute inset-0 min-w-0.5 transition-[clip-path] duration-(--motion-slow) ease-(--motion-ease) motion-reduce:transition-none" style={{ background: ink, clipPath: `inset(0 min(calc(100% - 2px), ${(1 - Math.min(1, gb / most)) * 100}%) 0 0 round var(--radius-micro))` }} />}
  </span>
);

/** The heads over `Figures`, in a `Strip`. */
export function FigureHeads() {
  const t = useTranslations('workStatus.resources');
  const head = 'justify-self-end whitespace-nowrap';
  return (
    <>
      <span className={cn(head, '[grid-area:cores]')}><span className="@max-[860px]/list:hidden">{t('cpuCores')}</span><span className="hidden @max-[860px]/list:inline">{t('cpu')}</span></span>
      <span className={cn(head, '[grid-area:memory]')}><span className="@max-[860px]/list:hidden">{t('memoryGb')}</span><span className="hidden @max-[860px]/list:inline">{t('memory')}</span></span>
    </>
  );
}

/** Unfolds what one row stands for; on a narrow list it stands at the end of the name. */
export function Toggle({ isOpen, onPress, testId, name }: { isOpen: boolean; onPress: () => void; testId: string; name: string }) {
  const own = useTranslations('thisComputer');
  const words = own(isOpen ? 'showLess' : 'showAll');
  return (
    <Button size="xs" variant="fill" data-testid={testId} aria-expanded={isOpen} aria-label={`${words}: ${name}`} onClick={onPress}
      className="shrink-0 justify-self-start [grid-area:fact]">
      {words}
    </Button>
  );
}

/** On a narrow list one line of both: the press after the name stands on into the empty start of the cores, and the name gives way to it. */
export const NameAndFact = ({ children }: { children: ReactNode }) => (
  <div className="contents @max-[860px]/list:-mr-5 @max-[860px]/list:flex @max-[860px]/list:items-center @max-[860px]/list:justify-between @max-[860px]/list:[grid-column:name] @max-[860px]/list:[grid-row:1/-1]">{children}</div>
);

export const Name = ({ children, className }: { children: ReactNode; className?: string }) => (
  <span title={typeof children === 'string' ? children : undefined} className={cn('min-w-0 truncate pr-1.5 text-body-lg leading-body-lg [grid-area:name]', className)}>{children}</span>
);
