import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { isCalmer } from '@/shared/lib/tickets/relations/listed-lines';
import { ticketOfLine, type RelationWords } from '@/shared/lib/tickets/relations/use-relation-words';
import { LineTag } from '@/shared/ui/marks/line-tag';
import { PlaceName } from '@/shared/ui/marks/place-name';
import { MAP_PANEL_ROW, MAP_PANEL_ROW_CHOSEN } from '@/shared/ui/surfaces/map-list-panel';

import type { LensRow } from '../model/lens-stand';
import { ToArrow } from './ToArrow';
import { PRIMARY, SECONDARY, TERTIARY } from './tones';

interface LineRowsProps {
  rows: readonly LensRow[];
  weaker: LensRow | null;
  chosenKey: string;
  /** The line under the pointer on the map. */
  pointedKey: string | null;
  names: RelationWords;
  onChoose: (key: string) => void;
  onPoint: (key: string | null) => void;
}

/** The lines as rows, in the order they were answered; one row takes Tab, and the arrows lead to the others. */
export function LineRows({ rows, weaker, chosenKey, pointedKey, names, onChoose, onPoint }: LineRowsProps) {
  const t = useTranslations('topology.outside');
  const words = useTranslations('tickets.relations');
  const list = useRef<HTMLDivElement>(null);
  const [reached, setReached] = useState<string | null>(null);
  const all = weaker ? [...rows, weaker] : rows;
  const tabStop = all.some(({ line }) => line.key === reached) ? reached : chosenKey;

  useEffect(() => {
    list.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [chosenKey]);

  const step = (event: KeyboardEvent) => {
    const at = all.findIndex(({ line }) => line.key === tabStop);
    const to = { ArrowDown: Math.min(at + 1, all.length - 1), ArrowUp: Math.max(at - 1, 0), Home: 0, End: all.length - 1 }[event.key];
    if (to === undefined || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    list.current?.querySelectorAll<HTMLElement>('[data-relation]')[to]?.focus();
  };
  const rowOf = (row: LensRow) => (
    <LineRow key={row.line.key} row={row} isChosen={row.line.key === chosenKey} isPointed={row.line.key === pointedKey} isTabStop={row.line.key === tabStop} names={names} onChoose={onChoose} onPoint={onPoint} onReach={setReached} />
  );
  return (
    <div ref={list} onKeyDown={step} className="border-t border-[color:var(--map-panel-zone-divider)] px-[var(--map-panel-pad)] pb-1.5 pt-1">
      <p aria-hidden className={cn('flex h-6 items-center gap-2 text-label', TERTIARY)}>
        <span className="min-w-0 truncate">{words('from')}</span>
        <ToArrow />
        <span className="min-w-0 flex-1 truncate">{words('to')}</span>
        <span className="flex-none">{t('num')}</span>
      </p>
      <ol className="flex flex-col" data-testid="outside-lens-lines">{rows.map(rowOf)}</ol>
      {weaker ? (
        <>
          <h3 className={cn('pb-0.5 pl-6 pt-2.5 text-label', TERTIARY)}>{words(isCalmer(weaker.line) ? 'calmer' : 'weakHead')}</h3>
          <ul data-testid="outside-lens-weaker">{rowOf(weaker)}</ul>
        </>
      ) : null}
    </div>
  );
}

interface LineRowProps extends Pick<LineRowsProps, 'names' | 'onChoose' | 'onPoint'> {
  row: LensRow;
  isChosen: boolean;
  isPointed: boolean;
  isTabStop: boolean;
  onReach: (key: string) => void;
}

function LineRow({ row: { line, isDrawn, isToOnMap }, isChosen, isPointed, isTabStop, names, onChoose, onPoint, onReach }: LineRowProps) {
  const t = useTranslations('topology.outside');
  const words = useTranslations('tickets.relations');
  const { key, number, from, to, changed, of } = line;
  const ticket = ticketOfLine(line);
  const note = !isDrawn ? t('noLine') : isToOnMap ? null : t('offMap');
  return (
    <li>
      <button
        type="button"
        data-relation={key}
        aria-pressed={isChosen}
        aria-label={names.saidOfRow(line)}
        tabIndex={isTabStop ? 0 : -1}
        onClick={() => onChoose(key)}
        onFocus={() => {
          onReach(key);
          onPoint(key);
        }}
        onBlur={() => onPoint(null)}
        onPointerEnter={() => onPoint(key)}
        onPointerLeave={() => onPoint(null)}
        className={cn(
          MAP_PANEL_ROW,
          'grid h-[46px] grid-cols-[1rem_minmax(0,1fr)] items-start gap-x-2 gap-y-0 py-[3px]',
          isPointed && 'bg-[color:var(--map-panel-row-hover)]',
          isChosen && MAP_PANEL_ROW_CHOSEN,
        )}
      >
        <span className="mt-0.5 flex h-4">{number === null ? null : <LineTag number={number} isFilled={isChosen} isUndrawn={!isDrawn} />}</span>
        <span className="flex h-5 min-w-0 items-baseline gap-2 text-body">
          <PlaceName name={names.shortOf(from)} className={cn('flex-1', PRIMARY)} pathClassName="text-code leading-body" />
          <span className={cn('flex-none whitespace-nowrap text-label tabular-nums', SECONDARY)}>{words('line', { k: changed, n: of })}</span>
        </span>
        <span className="col-start-2 flex h-5 min-w-0 items-center gap-1.5 text-body">
          <ToArrow />
          <PlaceName name={names.shortOf(to)} className={isChosen ? PRIMARY : SECONDARY} pathClassName="text-code leading-body" />
          {note === null && ticket === null ? null : (
            <span className={cn('ml-auto flex flex-none items-center gap-2 whitespace-nowrap pl-1 text-label', TERTIARY)}>
              {note}
              {ticket === null ? null : <span className={cn('tabular-nums', SECONDARY)}>{ticket}</span>}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}
