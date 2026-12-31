import { memo } from 'react';
import { Search } from 'lucide-react';
import { useFormatter, useTranslations } from 'use-intl';

import type { Part } from '@/shared/contract/tickets';
import { cn } from '@/shared/lib/cn';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import type { ListedLine } from '@/shared/lib/tickets/relations/listed-lines';
import { keyOf } from '@/shared/lib/tickets/relations/place-key';
import type { RelationWords } from '@/shared/lib/tickets/relations/use-relation-words';
import { RowList } from '@/shared/ui/controls/row-list';
import { Input } from '@/shared/ui/fields/input';
import { LineTag } from '@/shared/ui/marks/line-tag';
import { PlaceName } from '@/shared/ui/marks/place-name';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { PAGE_TITLE } from '@/shared/ui/tokens/page-frame';

import { FOCUS, SECONDARY, TERTIARY } from './marks';

/** With more of them a search is worth its place, and it alone shows those no ticket had as its scope. */
const MOST_WITHOUT_SEARCH = 14;

interface AllPartsProps {
  parts: readonly Part[];
  numbered: readonly ListedLine[];
  names: RelationWords;
  text: string;
  onText: (text: string) => void;
  onPart: (key: string) => void;
}

/** Every part with the number of its tickets, those without a line too. */
export const AllParts = memo(function AllParts({ parts, numbered, names, text, onText, onPart }: AllPartsProps) {
  const t = useTranslations('tickets.relations');
  const format = useFormatter();
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const isLong = parts.length > MOST_WITHOUT_SEARCH;
  const shown = parts
    .filter(({ tickets }) => tickets > 0 || !isLong || words.length > 0)
    .map(({ place, tickets }) => ({ key: keyOf(place), name: names.nameOf(place), tickets }))
    .filter(({ key, name }) => words.every((word) => key.toLowerCase().includes(word) || name.text.toLowerCase().includes(word)));
  const linesFrom = (key: string) => numbered.filter(({ from }) => keyOf(from) === key);
  return (
    <section>
      <div className="mb-2 flex min-h-8 items-center justify-between gap-4">
        <h2 className={cn(PAGE_TITLE, 'min-w-0 break-words text-title leading-title font-[var(--font-weight-strong)]')}>{t('allParts')}</h2>
        {isLong ? (
          <div className="flex h-8 w-55 flex-none items-center gap-2 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] pl-3 pr-1 focus-within:border-[color:var(--color-indigo-focus-ring)]">
            <Search aria-hidden size={ICON_SIZE.md} className={cn('flex-none', TERTIARY)} />
            <Input
              data-testid="tickets-relations-find"
              frame="bare"
              className="min-w-0 flex-1"
              aria-label={t('find')}
              placeholder={t('find')}
              value={text}
              onChange={(event) => onText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Escape' || text === '' || isImeComposing(event)) return;
                event.preventDefault();
                event.stopPropagation();
                onText('');
              }}
            />
          </div>
        ) : null}
      </div>
      <p role="status" className={cn('text-body-lg leading-body-lg', SECONDARY)}>{shown.length === 0 && words.length > 0 ? t('noPart') : null}</p>
      <RowList label={t('allParts')} testId="tickets-relations-parts" className="gap-x-16 @wide/page:grid @wide/page:grid-cols-2">
        {shown.map(({ key, name, tickets }) => {
          const lines = linesFrom(key);
          return (
            <li key={key} className="min-w-0">
              <button
                type="button"
                data-row
                data-part-row={key}
                aria-label={[name.text, t('ofPart', { n: tickets }), ...lines.map(({ number }) => t('lineFrom', { n: number! }))].join(', ')}
                onClick={() => onPart(key)}
                className={cn('-mx-3 grid h-9 w-[calc(100%+1.5rem)] grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-4 rounded-[var(--radius-card)] px-3 text-left transition-colors hover:bg-[color:var(--color-overlay-1)] active:bg-[color:var(--color-overlay-2)]', FOCUS)}
              >
                <span className={cn('text-body tabular-nums', TERTIARY)}>{format.number(tickets)}</span>
                <span className="flex min-w-0 items-center gap-2.5">
                  <PlaceName name={name} className={cn('text-body-lg leading-body-lg', SECONDARY)} pathClassName="text-code leading-body-lg" />
                  {lines.length > 0 ? <span className="flex flex-none gap-1">{lines.map((line) => <LineTag key={line.key} number={line.number!} />)}</span> : null}
                </span>
              </button>
            </li>
          );
        })}
      </RowList>
    </section>
  );
});
