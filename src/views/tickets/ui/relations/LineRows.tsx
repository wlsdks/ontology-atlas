import { memo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { ListedLine } from '@/shared/lib/tickets/relations/listed-lines';
import type { RelationWords } from '@/shared/lib/tickets/relations/use-relation-words';
import { standingOf } from '@/shared/lib/tickets/ticket-standing';
import { RowList } from '@/shared/ui/controls/row-list';
import { TextPress } from '@/shared/ui/controls/text-press';
import { LineTag } from '@/shared/ui/marks/line-tag';
import { PlaceName } from '@/shared/ui/marks/place-name';
import { areaRowClass } from '@/shared/ui/surfaces/area';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { GroupHead, LIST_SAYS } from '../list/TicketList';
import { StandingMark } from '../Standing';
import { Fold } from './Fold';
import { FOCUS, SECONDARY, TERTIARY } from './marks';

const WEAKER_AT_ONCE = 20;

interface LineRowsProps {
  opened: string | null;
  /** The line the pointer is on, here or in the picture. */
  pointed: string | null;
  names: RelationWords;
  onPress: (key: string) => void;
  onPoint: (key: string | null) => void;
}

/** The numbered lines, those with a ticket, and the other weaker ones behind one press. */
export function LineRows({ numbered, settling, weaker, beyond, label, opened, pointed, ...rows }: LineRowsProps & { numbered: readonly ListedLine[]; settling: readonly ListedLine[]; weaker: readonly ListedLine[]; beyond: number; label: string }) {
  const t = useTranslations('tickets');
  const at = weaker.findIndex(({ key }) => key === opened);
  const reached = at < 0 ? WEAKER_AT_ONCE : Math.ceil((at + 1) / WEAKER_AT_ONCE) * WEAKER_AT_ONCE;
  const [isOpen, setOpen] = useState(at >= 0);
  const [shown, setShown] = useState(reached);
  // The row of an opened line is always there to go back to, also where the picture or an address opened it, or a
  // new answer made it a weaker one.
  const openedHere = at >= 0 ? opened : null;
  const [lastHere, setLastHere] = useState(openedHere);
  if (openedHere !== lastHere) {
    setLastHere(openedHere);
    if (at >= 0) {
      setOpen(true);
      setShown(Math.max(shown, reached));
    }
  }
  const rowOf = (line: ListedLine) => <LineRow key={line.key} line={line} isOpened={line.key === opened} isPointed={line.key === pointed} {...rows} />;
  const hidden = weaker.length - shown;
  const all = t('relations.weaker', { n: weaker.length + beyond });
  return (
    <>
      <RowList label={label} testId="tickets-relations-lines" className="gap-1 pl-2">
        {[...numbered, ...settling].map(rowOf)}
      </RowList>
      {weaker.length > 0 ? (
        <div className="pb-1.5 pt-1">
          <Fold label={isOpen ? t('whyLess') : all} isOpen={isOpen} onToggle={() => setOpen(!isOpen)} className="ml-19.25">
            <RowList label={all} testId="tickets-relations-weaker" className="gap-1 pl-2 pt-1.5">
              {weaker.slice(0, shown).map(rowOf)}
            </RowList>
            {hidden > 0 ? <TextPress className="ml-19.25 mt-1.5" onClick={() => setShown(shown + WEAKER_AT_ONCE)}>{t('whyMore', { count: Math.min(WEAKER_AT_ONCE, hidden) })}</TextPress> : beyond > 0 ? <p className={cn('ml-19.25 mt-1.5 text-body leading-body', TERTIARY)}>{t('relations.weakerMost', { n: weaker.length })}</p> : null}
          </Fold>
        </div>
      ) : null}
    </>
  );
}

/** The lines that a ticket settled and that seldom come up since. */
export function CalmerRows({ lines, opened, pointed, ...rows }: LineRowsProps & { lines: readonly ListedLine[] }) {
  const t = useTranslations('tickets.relations');
  return (
    <>
      <GroupHead name={t('calmer')} />
      <p className={cn(LIST_SAYS, 'pb-2.5')}>{t('calmerSays')}</p>
      <RowList label={t('calmer')} testId="tickets-relations-calmer" className="gap-1 pl-2">
        {lines.map((line) => <LineRow key={line.key} line={line} isOpened={line.key === opened} isPointed={line.key === pointed} {...rows} />)}
      </RowList>
    </>
  );
}

interface LineRowProps extends Pick<LineRowsProps, 'names' | 'onPress' | 'onPoint'> {
  line: ListedLine;
  isOpened: boolean;
  isPointed: boolean;
}

const LineRow = memo(function LineRow({ line, isOpened, isPointed, names, onPress, onPoint }: LineRowProps) {
  const t = useTranslations('tickets.relations');
  const { key, number, from, to, changed, of, work } = line;
  const came = names.workSaid(line);
  return (
    <li>
      <button
        type="button"
        data-row
        data-relation={key}
        data-opened={isOpened || undefined}
        aria-pressed={isOpened}
        aria-label={names.saidOfRow(line)}
        onClick={() => onPress(key)}
        onPointerEnter={() => onPoint(key)}
        onPointerLeave={() => onPoint(null)}
        className={cn(
          areaRowClass(isOpened),
          'grid min-h-16 grid-cols-[3.5rem_minmax(0,1fr)] content-start px-3.25 py-2.75 text-left transition-colors',
          FOCUS,
          isOpened ? 'text-[color:var(--color-text-primary)]' : cn(SECONDARY, 'hover:bg-[color:var(--color-overlay-1)] active:bg-[color:var(--color-overlay-2)]', isPointed && 'bg-[color:var(--color-overlay-1)]'),
        )}
      >
        <span className="mt-0.75 flex h-4">{number === null ? null : <LineTag number={number} isFilled={isOpened} />}</span>
        <span className="flex min-w-0 items-baseline gap-3 text-body-lg leading-body-lg">
          <PlaceName name={names.shortOf(from)} className={cn('flex-1', isOpened && 'font-[var(--font-weight-emphasis)]')} pathClassName="text-body leading-body-lg" />
          <span className={cn('flex-none whitespace-nowrap text-body tabular-nums', TERTIARY)}>{t('line', { k: changed, n: of })}</span>
        </span>
        <span className={cn('col-start-2 flex min-w-0 items-center gap-1.75 text-body leading-body', isOpened ? SECONDARY : TERTIARY)}>
          <ArrowRight aria-hidden size={ICON_SIZE.sm} className="flex-none" />
          <PlaceName name={names.shortOf(to)} pathClassName="text-code leading-body" />
        </span>
        {came === null ? null : (
          <span data-line-work={work.kind} className={cn('col-start-2 flex h-5 min-w-0 items-center gap-1.75 text-body leading-body tabular-nums', SECONDARY)}>
            {work.kind === 'on-it' ? <StandingMark standing={standingOf(work.row)} /> : null}
            <span className="truncate" title={came}>{came}</span>
          </span>
        )}
      </button>
    </li>
  );
});
