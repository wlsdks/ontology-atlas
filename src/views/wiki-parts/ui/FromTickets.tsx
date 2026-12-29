import { useTranslations } from 'use-intl';

import type { AskedMap, WikiPlace } from '@/shared/contract/wiki';
import { cn } from '@/shared/lib/cn';
import { Link } from '@/shared/ui/routing/link';

import { useTicketLines } from '../model/from-tickets';
import { wrapOf } from './use-wiki-words';

/** What the tickets that changed this part keep for the next one who comes here. Nothing stands here without a line. */
export function FromTickets({ root, map, place }: { root: string; map: AskedMap | null; place: WikiPlace }) {
  const t = useTranslations('wikiParts.tickets');
  const lines = useTicketLines(root, map, place);
  if (lines.length === 0) return null;
  return (
    <section data-testid="wiki-tickets" className="ml-[calc(var(--wiki-code-w)+var(--wiki-join-w))] mt-6.5">
      <h2 className="pb-2.5 text-title leading-title font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('title')}</h2>
      <ul>
        {lines.map(({ kind, text, ticket }, at) => (
          <li key={`${ticket} ${kind} ${at}`} className="border-t border-[color:var(--color-border-soft)]">
            <Link
              to="/$locale/tickets/"
              search={{ ticket }}
              className="grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-baseline gap-x-4 rounded-chip py-3 text-body-lg leading-body-lg text-[color:var(--color-text-primary)] outline-none hover:bg-[color:var(--color-overlay-1)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
            >
              <span className="text-body leading-body text-[color:var(--color-text-tertiary)]">{t(kind)}</span>
              <span className={cn('line-clamp-3 max-w-160 text-pretty', wrapOf(text))}>{text}</span>
              <span className="text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">{ticket}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
