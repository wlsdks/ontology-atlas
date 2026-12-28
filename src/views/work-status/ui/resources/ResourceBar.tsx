import { Children, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import type { MonitorSession } from '../../model/monitor-view';
import { sessionColour } from '../bar/session-colour';
import { SessionTile } from '../SessionTile';
import { freeLabelFits, partLabelOf, rulerOf, underTileLefts, type BarPart, type PartLabel, type ResourceBarRead } from './resource-bars';
import { EMPTY_GROUND, RESOURCE_FORM, type ResourceSize } from './resource-form';

const STRONG_CLASS = 'font-[var(--font-weight-emphasis)]';
const FIGURE_CLASS: Record<ResourceSize, string> = {
  s: STRONG_CLASS,
  m: cn('mt-0.5 text-title leading-title', STRONG_CLASS),
  w: cn('mt-2 text-display leading-display tracking-display', STRONG_CLASS),
};

function Ruler({ bar, widthPx, heightPx, size, strongEvery }: { bar: ResourceBarRead; widthPx: number; heightPx: number; size: ResourceSize; strongEvery: number }) {
  return rulerOf(bar.total, strongEvery, widthPx).map(({ at, strong }) => {
    const height = (strong ? 12 : 6) * (size === 'w' ? 1.5 : 1);
    const free = at > bar.used;
    return (
      <rect key={at} x={Math.round((at / bar.total) * widthPx)} y={heightPx - height} width={strong ? 1.5 : 1} height={height}
        fill={free ? 'var(--color-text-primary)' : 'var(--color-canvas)'} fillOpacity={free ? (strong ? 0.34 : 0.16) : 0.55} />
    );
  });
}

/** The two stand side by side in a bar too low for two lines. */
function WordOverFigure({ size, word, figure }: { size: ResourceSize; word: ReactNode; figure: ReactNode }) {
  return size === 's' ? (
    <span className="flex h-full min-w-0 items-center gap-2 px-3.5"><span className="min-w-0 truncate">{word}</span><span className={cn('flex-none', STRONG_CLASS)}>{figure}</span></span>
  ) : (
    <span className={cn('block min-w-0 px-3', size === 'w' ? 'pt-3.25' : 'pt-2.5')}><span className="block truncate">{word}</span><span className={cn('block', FIGURE_CLASS[size])}>{figure}</span></span>
  );
}

function PartWords({ part, label, size, figure, roomy }: { part: BarPart; label: PartLabel; size: ResourceSize; figure: string; roomy: boolean }) {
  const t = useTranslations('workStatus.resources');
  const { session } = part;
  if (session === null) return <WordOverFigure size={size} word={t('outsidePrograms')} figure={figure} />;
  const tile = <SessionTile number={session.number} hue={session.hue} inverted />;
  if (label === 'full') {
    return (
      <span className={cn('block min-w-0 px-3', size === 'w' ? 'pt-3.25' : 'pt-2.5')}>
        <span className="flex items-center gap-1.75">{tile}<span className={cn('min-w-0 truncate', STRONG_CLASS)}>{session.name}</span></span>
        <span className={cn('block', FIGURE_CLASS[size])}>{figure}</span>
      </span>
    );
  }
  if (label === 'stacked') return <span className={cn('grid h-full content-start justify-items-start gap-1', size === 'w' ? 'pt-3.5' : 'pt-2.75', roomy ? 'pl-3' : 'justify-center')}>{tile}<span className={STRONG_CLASS}>{figure}</span></span>;
  if (label === 'beside') return <span className="flex h-full items-center gap-1.5 pl-2.25">{tile}<span className={STRONG_CLASS}>{figure}</span></span>;
  return <span className={cn('flex justify-center', size === 's' ? 'h-full items-center' : size === 'w' ? 'pt-3.5' : 'pt-2.75')}>{tile}</span>;
}

/** "CPU 7.0 / 18 cores": every language says the resource first, then what is used of the whole. */
function UsedOfTotal({ id, used, total, isOver }: { id: 'cpu' | 'memory'; used: string; total: number; isOver: boolean }) {
  const t = useTranslations('workStatus');
  const ink = isOver ? 'text-[color:var(--workshop-act-text)]' : 'text-[color:var(--color-text-primary)]';
  const [what, ...figures] = Children.toArray(t.rich(`bar.${id}`, {
    used,
    total,
    figure: chunks => (
      <>
        <span className={cn('mx-1 text-body-lg leading-body-lg', STRONG_CLASS, ink)}>{chunks}</span>
        {isOver ? <span className={cn('mr-1', STRONG_CLASS, ink)}>{t('computer.verdict.over')}</span> : null}
      </>
    ),
    unit: chunks => chunks,
  }));
  return <>{what}<span className="text-body leading-body-lg font-normal tabular-nums text-[color:var(--color-text-tertiary)]">{figures}</span></>;
}

/** What each session and everything else holds of one resource, to scale, with what is free. */
export function ResourceBar({ id, name, used, total, isOver, bar, size, strongEvery, unit, free, selected, dim, note, reading }: {
  id: 'cpu' | 'memory';
  /** The resource and its size, which stands alone until a figure is read. */
  name: string;
  used: string | null;
  total: number;
  isOver: boolean;
  bar: ResourceBarRead | null;
  size: ResourceSize;
  /** A longer mark on the ruler every this many units. */
  strongEvery: number;
  /** After the figure of the programs outside sessions, when it is not cores. */
  unit?: string;
  /** What is left, as a figure without its unit. */
  free: string;
  selected: MonitorSession | null;
  dim: boolean;
  /** Beside the heading: why this resource is short, or that it was not read. */
  note: ReactNode;
  reading: string;
}) {
  const t = useTranslations('workStatus');
  const box = useRef<HTMLDivElement>(null);
  const [widthPx, setWidthPx] = useState(0);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    const measure = () => setWidthPx(element.clientWidth);
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(element);
    return () => resized.disconnect();
  }, []);

  const heightPx = RESOURCE_FORM[size].bar;
  const px = (amount: number) => (bar ? (amount / bar.total) * widthPx : 0);
  const parts = bar?.parts.map(part => ({ part, label: partLabelOf(part, px(part.amount), size) })).filter(({ label, part }) => label !== 'none' || part.session === null) ?? [];
  const under = parts.filter(({ label }) => label === 'under').map(({ part }) => part);
  const lefts = underTileLefts(under.map(part => px(part.from + part.amount / 2)));
  const marked = parts.find(({ part }) => part.session !== null && part.session.key === selected?.key)?.part;
  const freePx = bar ? px(bar.total - bar.used) : 0;

  return (
    <section data-testid={`monitor-bar-${id}`} aria-label={name} className={cn('text-body leading-body', dim && 'opacity-55')}>
      <div className="flex items-baseline gap-4">
        <h2 className={cn('flex-none text-body-lg leading-body-lg text-[color:var(--color-text-primary)]', STRONG_CLASS)}>{used === null ? name : <UsedOfTotal id={id} used={used} total={total} isOver={isOver} />}</h2>
        {note}
      </div>
      <div ref={box} className="relative mt-2 overflow-hidden rounded-card tabular-nums" style={{ height: heightPx, background: EMPTY_GROUND }}>
        {bar ? (
          <>
            <svg aria-hidden width="100%" height={heightPx} className="absolute inset-0 block">
              {parts.map(({ part: { session, from, amount } }) => (
                <rect key={session?.key ?? 'outside'} x={px(from)} width={Math.max(1, px(amount) - (px(amount) > 3 ? 1 : 0))} height={heightPx} fill={session ? sessionColour(session.hue) : 'var(--work-unheld-body)'} />
              ))}
              <Ruler bar={bar} widthPx={widthPx} heightPx={heightPx} size={size} strongEvery={strongEvery} />
            </svg>
            {parts.map(({ part, label }) => (label === 'under' || label === 'none' ? null : (
              <div key={part.session?.key ?? 'outside'} data-part={part.session?.key ?? 'outside'} data-label={label}
                className={cn('absolute inset-y-0 overflow-hidden whitespace-nowrap', part.session ? 'text-[color:var(--color-canvas)]' : 'text-[color:var(--color-text-primary)]')}
                style={{ left: px(part.from), width: px(part.amount) }}>
                <PartWords part={part} label={label} size={size} roomy={px(part.amount) >= 46} figure={`${part.amount.toFixed(1)}${part.session === null && unit ? ` ${unit}` : ''}`} />
              </div>
            )))}
            {freeLabelFits(freePx, free, size) ? (
              <div data-testid={`monitor-free-${id}`} className="absolute inset-y-0 whitespace-nowrap text-[color:var(--color-text-primary)]" style={{ left: px(bar.used) }}>
                <WordOverFigure size={size} word={<span className="text-[color:var(--color-text-secondary)]">{t('resources.free')}</span>} figure={t.rich(id === 'cpu' ? 'computer.rowCores' : 'computer.rowMemory', {
                  cores: free,
                  gb: free,
                  value: chunks => chunks,
                  unit: chunks => (id === 'cpu' ? <span className="[&:lang(ko)]:-ml-[0.25em]">{chunks}</span> : chunks),
                })} />
              </div>
            ) : null}
          </>
        ) : (
          <span className="flex h-full items-center px-3 text-[color:var(--color-text-tertiary)]">{reading}</span>
        )}
      </div>
      <div className="relative h-5">
        {marked ? <span aria-hidden data-marked className="absolute top-0.5 h-0.5 bg-[color:var(--color-text-primary)]" style={{ left: px(marked.from), width: Math.max(4, px(marked.amount) - 1) }} /> : null}
        {under.map((part, index) => part.session && (
          <span key={part.session.key} data-part={part.session.key} data-label="under" className="absolute top-1.5 flex" title={`${part.session.name} ${part.amount.toFixed(1)}`} style={{ left: lefts[index] }}>
            <SessionTile number={part.session.number} hue={part.session.hue} size={16} />
          </span>
        ))}
      </div>
    </section>
  );
}
