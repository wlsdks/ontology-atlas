import { PanelLeft } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { FoldedList } from '@/shared/lib/navigation/use-folded-list';
import type { FoldLine } from '@/shared/lib/navigation/use-page-folds';

import { controlClass } from '../control-class';
import { Tooltip } from '../hints/tooltip';
import { ICON_SIZE } from '../tokens/icon-size';

export type PageListName = 'files' | 'commits' | 'hooks' | 'agents' | 'cases' | 'waiting' | 'proposals' | 'kept' | 'conflicts' | 'experiments' | 'tickets' | 'ticketsOfConcept' | 'parts' | 'unknowns' | 'settled';

/** In the title bar of a page too narrow for its list and its content: what the list holds, and the press that brings it. */
export function PageListButton({ list, name, count, controls, alarm = null, foldsAt = 'fold', isPressable = true }: {
  list: FoldedList;
  name: PageListName;
  /** As it is written, `200+` for a list that is read in part; `null` while it is not known. */
  count: number | string | null;
  /** The id of the list. */
  controls: string;
  /** What the page would say beside its name and has no room for. */
  alarm?: string | null;
  /** Where the page leaves its list out. */
  foldsAt?: FoldLine;
  /** False while the list has nothing to give way to: it then only says what the list holds. */
  isPressable?: boolean;
}) {
  const t = useTranslations('pageList');
  const { isShown, toggle, buttonRef } = list;
  const press = t(isShown ? 'hide' : 'show');
  const holds = count === null ? t(name) : `${t(name)} ${count}`;
  const button = (
      <button
        ref={buttonRef}
        type="button"
        data-testid="page-list-button"
        disabled={!isPressable}
        aria-pressed={isPressable ? isShown : undefined}
        aria-controls={controls}
        aria-label={[holds, alarm, isPressable ? press : null].filter(Boolean).join(', ')}
        onClick={toggle}
        className={controlClass({
          size: 'md',
          tone: 'secondary',
          hoverSurface: 'lift',
          hoverInk: 'strong',
          className: cn(
            'ml-1 h-7 min-h-7 shrink-0 self-center whitespace-nowrap py-0',
            isPressable
              ? 'bg-[color:var(--color-overlay-1)] aria-pressed:bg-[color:var(--color-overlay-3)] aria-pressed:text-[color:var(--color-text-primary)]'
              : // eslint-disable-next-line no-restricted-syntax -- it is a label then, and its words and number are what the bar says of the list.
                'border-transparent bg-transparent disabled:opacity-100',
            foldsAt === 'wide' ? '@wide/page:hidden' : '@fold/page:hidden',
          ),
        })}
      >
        <PanelLeft aria-hidden size={ICON_SIZE.lg} />
        {alarm ? <span aria-hidden data-testid="page-list-alarm" className="size-1.5 shrink-0 rounded-full bg-[color:var(--color-status-warning)]" /> : null}
        {t(name)}
        {count === null ? null : <span className="tabular-nums text-[color:var(--color-text-tertiary)]">{count}</span>}
      </button>
  );
  return isPressable ? <Tooltip side="bottom" content={press}>{button}</Tooltip> : button;
}
