import { memo } from 'react';

import { cn } from '@/shared/lib/cn';

import { tabsX } from '../../../model/relations/picture/far-ends';
import * as px from '../../../model/relations/picture/measures';
import type { Form } from '../../../model/relations/picture/paper';
import { hangingTab, paperAtRight, paperUnder, slimPaper, stripUnder, stubAcross, stubAtLeft } from '../../../model/relations/picture/paper-outline';

const PAPER = 'fill-[var(--paper)] transition-[fill]';
const STUB = 'fill-[var(--stub)] transition-[fill]';
const TAB = 'fill-[var(--color-status-warning)] transition-opacity';
const DIM = 'opacity-35';
const RUNS_ON_PX = 12;
const RING_PX = 3;
const MORE_ROOM_PX = 30;

interface TicketPaperProps {
  form: Form;
  width: number;
  height: number;
  paperPx: number;
  stubPx: number;
  /** Its two papers are still one. */
  isWhole: boolean;
  /** Nobody took it: its paper is not there yet. */
  isVacant?: boolean;
  tabs: number;
  /** As many of them as leave room for the numbers beside them; `null` where there are none. */
  mostTabs: number | null;
  isDim: boolean;
}

/** A ticket as it lies in the picture: its stub, its paper as far as something is written on it, and under it what is left for a person. */
export const TicketPaper = memo(function TicketPaper({ form, width, height, paperPx, stubPx, isWhole, isVacant = false, tabs, mostTabs, isDim }: TicketPaperProps) {
  const seam = <Seam form={form} stubPx={stubPx} width={width} height={paperPx} />;
  const tear = isWhole ? 0 : px.TEAR_PX;
  return (
    <svg aria-hidden width={width} height={height} className="absolute left-0 top-0 overflow-visible">
      {form === 'slim' ? (
        <>
          <path className={PAPER} d={slimPaper(width, height)} />
          {tabs > 0 ? <path className={cn(TAB, isDim && DIM)} d={hangingTab(2, height + 1)} /> : null}
        </>
      ) : form === 'wide' ? (
        <>
          <path className={STUB} d={stubAtLeft(stubPx, height)} />
          {isVacant ? <path className="fill-none stroke-[var(--color-border-strong)] [stroke-dasharray:4_4]" d={paperAtRight(stubPx + px.TEAR_PX, width - 0.5, height)} /> : <path className={PAPER} d={paperAtRight(stubPx + tear, width, paperPx)} />}
          {isWhole ? seam : null}
        </>
      ) : (
        <>
          {paperPx < height ? <path className={STUB} d={stripUnder(paperPx - 8, RUNS_ON_PX, height)} /> : null}
          <path className={STUB} d={stubAcross(width, px.STUB_ACROSS_PX)} />
          <path className={PAPER} d={paperUnder(px.STUB_ACROSS_PX + tear, width, paperPx)} />
          {isWhole ? seam : null}
        </>
      )}
      {form === 'slim' ? null : <Tabs count={tabs} most={mostTabs} x={tabsX(form, stubPx, isWhole)} y={paperPx} width={width} isDim={isDim} />}
      <rect x={-RING_PX} y={-RING_PX} width={width + 2 * RING_PX} height={(form === 'slim' ? height : paperPx) + 2 * RING_PX} rx={8} className="hidden fill-none stroke-[var(--color-indigo-focus-ring)] stroke-2 group-focus-visible/ticket:block" />
    </svg>
  );
});

function Seam({ form, stubPx, width, height }: { form: Form; stubPx: number; width: number; height: number }) {
  return <path className="fill-none stroke-[var(--color-canvas)] stroke-2 [stroke-dasharray:0_5] [stroke-linecap:round]" d={form === 'wide' ? `M${stubPx} 9V${height - 8}` : `M9 ${px.STUB_ACROSS_PX}H${width - 8}`} />;
}

function Tabs({ count, most, x, y, width, isDim }: { count: number; most: number | null; x: number; y: number; width: number; isDim: boolean }) {
  const room = Math.max(1, Math.floor((width - x - MORE_ROOM_PX) / px.TAB_PITCH_PX));
  const shown = most ?? (count > room ? Math.max(0, room - 2) : count);
  return (
    <>
      {Array.from({ length: shown }, (_, at) => <path key={at} className={cn(TAB, isDim && DIM)} d={hangingTab(x + at * px.TAB_PITCH_PX, y + 1)} />)}
      {shown < count ? <text x={x + shown * px.TAB_PITCH_PX + 2} y={y + 10} className="fill-[var(--color-text-quaternary)] text-label tabular-nums">+{count - shown}</text> : null}
    </>
  );
}
