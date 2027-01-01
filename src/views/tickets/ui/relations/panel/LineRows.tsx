import { memo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { ListedLine, ListedLines } from '@/shared/lib/tickets/relations/listed-lines';
import type { RelationWords } from '@/shared/lib/tickets/relations/use-relation-words';
import { standingOf } from '@/shared/lib/tickets/ticket-standing';
import { RowList } from '@/shared/ui/controls/row-list';
import { TextPress } from '@/shared/ui/controls/text-press';
import { PlaceName } from '@/shared/ui/marks/place-name';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { StandingMark } from '../../Standing';
import { Fold } from './Fold';
import { SECONDARY, TERTIARY } from './marks';
import { PANEL_ROW, PanelHead } from './RelationsPanel';

const WEAKER_AT_ONCE = 20;

interface LineRowsProps {
  lines: ListedLines;
  /** What the section is called. */
  label: string;
  isFirst: boolean;
  names: RelationWords;
  /** The line that was open last, whose row is there to go back to. */
  last: string | null;
  onPress: (key: string) => void;
}

/** The scopes tickets often went beyond: those said of most tickets, those with a ticket, the weaker ones behind one press, and the ones that went calm. */
export function LineRows({ lines: { numbered, settling, weaker, calmer, beyond }, label, isFirst, last, ...rows }: LineRowsProps) {
  const t = useTranslations('tickets');
  const at = weaker.findIndex(({ key }) => key === last);
  const [isOpen, setOpen] = useState(at >= 0);
  const [shown, setShown] = useState(Math.max(1, Math.ceil((at + 1) / WEAKER_AT_ONCE)) * WEAKER_AT_ONCE);
  const rowOf = (line: ListedLine) => <LineRow key={line.key} line={line} {...rows} />;
  const hidden = weaker.length - shown;
  const all = t('relations.weaker', { n: weaker.length + beyond });
  return (
    <>
      <PanelHead isFirst={isFirst} name={label} />
      <RowList label={label} testId="tickets-relations-lines">{[...numbered, ...settling].map(rowOf)}</RowList>
      {weaker.length > 0 ? (
        <div className="pt-1">
          <Fold label={isOpen ? t('whyLess') : all} isOpen={isOpen} onToggle={() => setOpen(!isOpen)}>
            <RowList label={all} testId="tickets-relations-weaker" className="px-2.5 pt-1">{weaker.slice(0, shown).map(rowOf)}</RowList>
            {hidden > 0 ? <TextPress className="mt-1" onClick={() => setShown(shown + WEAKER_AT_ONCE)}>{t('whyMore', { count: Math.min(WEAKER_AT_ONCE, hidden) })}</TextPress> : beyond > 0 ? <p className={cn('mt-1 text-body leading-body', TERTIARY)}>{t('relations.weakerMost', { n: weaker.length })}</p> : null}
          </Fold>
        </div>
      ) : null}
      {calmer.length > 0 ? (
        <>
          <PanelHead name={t('relations.calmer')} />
          <p className={cn('mb-1.5 text-body leading-body', TERTIARY)}>{t('relations.calmerSays')}</p>
          <RowList label={t('relations.calmer')} testId="tickets-relations-calmer">{calmer.map(rowOf)}</RowList>
        </>
      ) : null}
    </>
  );
}

const LineRow = memo(function LineRow({ line, names, onPress }: { line: ListedLine; names: RelationWords; onPress: (key: string) => void }) {
  const t = useTranslations('tickets.relations');
  const { key, from, to, changed, of, work } = line;
  const came = names.workSaid(line);
  return (
    <li>
      <button type="button" data-row data-relation={key} aria-label={names.saidOfRow(line)} onClick={() => onPress(key)} className={cn(PANEL_ROW, 'grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] items-center gap-x-2 py-1.25 text-[color:var(--color-text-primary)]')}>
        <PlaceName name={names.shortOf(from)} pathClassName="text-code" />
        <ArrowRight aria-hidden size={ICON_SIZE.sm} className={TERTIARY} />
        <PlaceName name={names.shortOf(to)} pathClassName="text-code" />
        <span className={cn('whitespace-nowrap tabular-nums', TERTIARY)}>{t('line', { k: changed, n: of })}</span>
        {came === null ? null : (
          <span data-line-work={work.kind} className={cn('col-span-4 flex min-w-0 items-center gap-1.75 tabular-nums', SECONDARY)}>
            {work.kind === 'on-it' ? <StandingMark standing={standingOf(work.row)} /> : null}
            <span className="truncate" title={came}>{came}</span>
          </span>
        )}
      </button>
    </li>
  );
});
