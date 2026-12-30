import type { Ref } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Link } from '@/shared/ui/routing/link';

import type { TicketLine } from '../model/from-tickets';
import { wrapOf } from './use-wiki-words';

/** What the tickets that changed this part keep for the next one who comes here. */
export function FromTickets({ lines, headingRef }: { lines: readonly TicketLine[]; headingRef: Ref<HTMLUListElement> }) {
  const t = useTranslations('wikiParts.tickets');
  return (
    <ul ref={headingRef} tabIndex={-1} aria-label={t('title')} data-testid="wiki-tickets" className="outline-none">
      {lines.map(({ kind, text, ticket }, at) => (
        <li key={`${ticket} ${kind} ${at}`}>
          <Link
            to="/$locale/tickets/"
            search={{ ticket }}
            className="-mx-3 grid grid-cols-[4rem_minmax(0,1fr)_auto] items-baseline gap-x-4 rounded-chip px-3 py-2 text-body-lg leading-body-lg text-[color:var(--color-text-secondary)] outline-none transition-colors hover:bg-[color:var(--color-overlay-1)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
          >
            <span className="text-body leading-body text-[color:var(--color-text-tertiary)]">{t(kind)}</span>
            <span className={cn('line-clamp-3 text-pretty', wrapOf(text))}>{text}</span>
            <span className="text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">{ticket}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
