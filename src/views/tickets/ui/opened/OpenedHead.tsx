import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { OpenedTicket } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import { PAGE_TITLE } from '@/shared/ui/tokens/page-frame';

import { standingOf } from '../../model/ticket-standing';
import { Standing, standingTime } from '../Standing';
import type { TicketWords } from '../use-ticket-words';

/** The title of what is open, what stands over it, the words it was asked in, and its one press. */
export function OpenedHead({ title, above, asked, whose, lede, action }: { title: string; above?: ReactNode; asked?: string; whose?: string; lede?: string; action?: ReactNode }) {
  const t = useTranslations('tickets');
  const isTitleAlone = !asked || asked.trim() === title.trim();
  return (
    <header className="flex items-start justify-between gap-6">
      <div className="min-w-0">
        {above}
        <h2 className={cn(PAGE_TITLE, 'break-words font-[var(--font-weight-emphasis)]')}>{title}</h2>
        {isTitleAlone ? null : (
          <p className="mt-1.5 max-w-[56.25rem] whitespace-pre-line break-words text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">
            {t('quote', { words: asked })}
            {/* A space, not a margin, which would stay in front of the words on a line of their own. */}
            {'\u2002'}
            <span className="whitespace-nowrap text-body text-[color:var(--color-text-quaternary)]">{whose}</span>
          </p>
        )}
        {lede ? <p className="mt-1.5 max-w-[56.25rem] break-words text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{lede}</p> : null}
      </div>
      {action ? <div className="flex flex-none gap-2">{action}</div> : null}
    </header>
  );
}

/** The head of a ticket: its state and what its agent does this moment (`now`), whose words it was asked in, or the tickets it was left over from. */
export function TicketHead({ ticket: { row, asked, askedIs, from }, now, words, action }: { ticket: OpenedTicket; now?: ReactNode; words: TicketWords; action?: ReactNode }) {
  const t = useTranslations('tickets');
  const origins = new Set(from.map(({ ticket }) => ticket));
  const [first] = origins;
  const whose = first === undefined ? t(`whose.${askedIs}`) : origins.size > 1 ? t('from.leftBySeveral', { count: origins.size }) : t('from.left', { ticket: first });
  const above = (
    <div data-testid="ticket-standing" className="mb-1.5 flex h-6 min-w-0 items-center gap-2 text-body-lg leading-body-lg">
      <Standing standing={standingOf(row)} isLarge />
      <span className="flex-none text-body tabular-nums text-[color:var(--color-text-tertiary)]">{standingTime(row, words)}</span>
      {now}
    </div>
  );
  return <OpenedHead above={above} title={row.title} asked={asked} whose={whose} action={action} />;
}
