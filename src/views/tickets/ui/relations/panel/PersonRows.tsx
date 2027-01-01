import { useEffect, useState } from 'react';
import { useTranslations } from 'use-intl';

import type { LeftForPerson } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import { AuthoredText } from '@/shared/ui/authored-text/authored-text';
import { RowList } from '@/shared/ui/controls/row-list';
import { TextPress } from '@/shared/ui/controls/text-press';

import { TERTIARY } from './marks';
import { PANEL_ROW, PanelHead } from './RelationsPanel';

const ROWS_AT_FIRST = 9;

/** What only a person can do of what the tickets left, the newest first. */
export function PersonRows({ left: { count, lines }, onTicket, onPoint }: { left: LeftForPerson; onTicket: (number: string) => void; onPoint: (number: string | null) => void }) {
  const all = useTranslations('tickets');
  const relations = useTranslations('tickets.relations');
  const t = useTranslations('tickets.relations.panel');
  const [isWhole, setWhole] = useState(false);
  // A row that goes away under the pointer points at nothing any more.
  useEffect(() => () => onPoint(null), [onPoint]);
  if (lines.length === 0) return null;
  const hidden = lines.length - ROWS_AT_FIRST;
  return (
    <section data-testid="tickets-for-person-list">
      <PanelHead isFirst name={all('settledBy.person')} beside={count > lines.length ? relations('weakerMost', { n: lines.length }) : null} />
      <p className={cn('mb-1.5 text-body leading-body', TERTIARY)}>{t('forPersonSays')}</p>
      <RowList label={all('settledBy.person')}>
        {(isWhole ? lines : lines.slice(0, ROWS_AT_FIRST)).map(({ ticket, title, line, text }) => (
          <li key={`${ticket} ${line}`}>
            <button type="button" data-row title={`${title}\n${text}`} onClick={() => onTicket(ticket)} onPointerEnter={() => onPoint(ticket)} onPointerLeave={() => onPoint(null)} className={cn(PANEL_ROW, 'grid grid-cols-[minmax(44px,max-content)_minmax(0,1fr)] gap-2 py-1.25 text-[color:var(--color-text-primary)]')}>
              <span className={cn('tabular-nums', TERTIARY)}>{ticket}</span>
              <span className="line-clamp-2 break-keep"><AuthoredText text={text} codeClassName="font-mono text-code" /></span>
            </button>
          </li>
        ))}
      </RowList>
      {hidden > 0 ? <TextPress aria-expanded={isWhole} className="mt-0.5" onClick={() => setWhole(!isWhole)}>{isWhole ? all('whyLess') : all('whyMore', { count: hidden })}</TextPress> : null}
    </section>
  );
}
