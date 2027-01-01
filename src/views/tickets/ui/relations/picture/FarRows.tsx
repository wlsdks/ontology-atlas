import { Fragment, memo } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Tooltip } from '@/shared/ui';

import { farRowTop, type FarEnd, type FarRow } from '../../../model/relations/picture/far-ends';
import { FAR_ROW_PX } from '../../../model/relations/picture/measures';
import { ARROW, BITE_PX } from './RewriteLines';

export interface ShownFarRow {
  /** The ticket it stands at, and where that is. */
  number: string;
  x: number;
  y: number;
  paperPx: number;
  side: 'out' | 'into';
  row: FarRow;
  isOwnerPressed: boolean;
  isOwnerDim: boolean;
}

interface FarRowsProps {
  rows: readonly ShownFarRow[];
  pressed: string | null;
  titleOf: (number: string) => string;
}

const ON = 'text-[color:var(--color-text-primary)]';
const AT_REST = 'text-[color:var(--color-text-tertiary)]';
const DIM = 'text-[color:var(--color-text-quaternary)]';
/** From the top of the words: where the arrow's line begins, and how long it is. */
const LINE_PX = { out: 9, into: 12 } as const;

/**
 * Joins whose ends stand too far apart to be seen at once: a short arrow with the numbers of the other ends, under the
 * later ticket and over the earlier one. A voice hears them in the names of the tickets, and the keyboard goes by the panel.
 */
export const FarRows = memo(function FarRows({ rows, pressed, titleOf }: FarRowsProps) {
  const t = useTranslations('tickets.relations.picture');
  return (
    // The press gives the focus to the ticket it leads to, so none of them takes it.
    <div aria-hidden data-testid="tickets-far-joins" onMouseDown={(event) => event.preventDefault()} className="pointer-events-none absolute inset-0 group-data-arriving/picture:animate-[panelCrossfadeIn_var(--motion-settle)_var(--motion-ease)_var(--motion-slow)_both]">
      {rows.map(({ number: owner, x, y, paperPx, side, row, isOwnerPressed, isOwnerDim }) => {
        const inkOf = ({ number }: Pick<FarEnd, 'number'>) => (isOwnerPressed || number === pressed ? ON : pressed !== null || isOwnerDim ? DIM : AT_REST);
        const isOn = isOwnerPressed || (pressed !== null && row.shown.some(({ number }) => number === pressed));
        return (
          <div key={`${owner} ${side}`} data-far-row={`${owner} ${side}`} className="absolute h-4" style={{ left: x, top: y + farRowTop(side, paperPx), width: row.wordsEndX }}>
            <svg width={1} height={FAR_ROW_PX} className={cn('absolute top-0 overflow-visible transition-opacity', (pressed !== null || isOwnerDim) && !isOn && 'opacity-15')} style={{ left: row.arrowX }}>
              {side === 'into' ? <circle className="fill-[var(--color-canvas)]" cx={0} cy={FAR_ROW_PX - 1} r={BITE_PX} /> : null}
              <path className="fill-none stroke-[var(--color-indigo-accent)] [stroke-width:2.5]" d={`M0 0V${LINE_PX[side]}`} />
              <path className="fill-[var(--color-indigo-accent)]" d={ARROW} transform={`translate(0 ${side === 'into' ? FAR_ROW_PX - 2 : LINE_PX.out + 2}) rotate(90)`} />
            </svg>
            <span className={cn('pointer-events-auto absolute right-0 top-0 whitespace-nowrap text-label tabular-nums transition-colors', inkOf({ number: '' }))}>
              {row.shown.map((end, at) => (
                <Fragment key={end.number}>
                  {at > 0 ? ', ' : null}
                  <Tooltip content={t('farHint', { n: end.lines, title: titleOf(end.number) })} description={null}>
                    <button type="button" tabIndex={-1} data-far-to={end.number} data-far-from={owner} className={cn('underline-offset-3 transition-colors hover:text-[color:var(--color-text-primary)] hover:underline', inkOf(end))}>{end.number}</button>
                  </Tooltip>
                </Fragment>
              ))}
              {row.more > 0 ? <> <button type="button" tabIndex={-1} data-far-more={owner} className="underline-offset-3 transition-colors hover:text-[color:var(--color-text-primary)] hover:underline">{t('more', { n: row.more })}</button></> : null}
            </span>
          </div>
        );
      })}
    </div>
  );
});
