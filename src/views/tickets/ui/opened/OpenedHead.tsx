import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { OpenedTicket } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import { PAGE_TITLE } from '@/shared/ui/tokens/page-frame';

import type { StepOfTicket } from '../../model/steps-of-ticket';
import type { TicketWords } from '../use-ticket-words';
import { NowLine } from './NowLine';

/** The title of what is open, what stands under it, the words it was asked in, and its one press. */
export function OpenedHead({ title, below, asked, whose, lede, action }: { title: string; below?: ReactNode; asked?: string; whose?: string; lede?: string; action?: ReactNode }) {
  const t = useTranslations('tickets');
  const isTitleAlone = !asked || asked.trim() === title.trim();
  return (
    <header className="flex items-start justify-between gap-6">
      <div className="min-w-0">
        <h2 className={cn(PAGE_TITLE, 'break-words font-[var(--font-weight-strong)]')}>{title}</h2>
        {below}
        {isTitleAlone ? null : (
          <p className="mt-1.5 max-w-[56.25rem] whitespace-pre-line break-words text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">
            {/* A word joiner: WebKit breaks a Korean page's line before a closing quote. */}
            {t('quote', { words: `${asked.trim()}\u2060` })}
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

const NO_STEPS: readonly StepOfTicket[] = [];

/** The head of a ticket: its title, what goes on with it now, and whose words it was asked in, or the tickets it was left over from. */
export function TicketHead({ ticket: { row, asked, askedIs, from }, steps = NO_STEPS, words, action }: { ticket: OpenedTicket; steps?: readonly StepOfTicket[]; words: TicketWords; action?: ReactNode }) {
  const t = useTranslations('tickets');
  const origins = new Set(from.map(({ ticket }) => ticket));
  const [first] = origins;
  const whose = first === undefined ? t(`whose.${askedIs}`) : origins.size > 1 ? t('from.leftBySeveral', { count: origins.size }) : t('from.left', { ticket: first });
  return <OpenedHead title={row.title} below={<NowLine row={row} steps={steps} words={words} />} asked={asked} whose={whose} action={action} />;
}
