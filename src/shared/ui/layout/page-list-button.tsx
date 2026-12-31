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
export function PageListButton({ list, name, count, controls, alarm = null, foldsAt = 'fold' }: {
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
}) {
  const t = useTranslations('pageList');
  const { isShown, toggle, buttonRef } = list;
  const press = t(isShown ? 'hide' : 'show');
  const holds = count === null ? t(name) : `${t(name)} ${count}`;
  return (
    <Tooltip side="bottom" content={press}>
      <button
        ref={buttonRef}
        type="button"
        data-testid="page-list-button"
        aria-pressed={isShown}
        aria-controls={controls}
        aria-label={[holds, alarm, press].filter(Boolean).join(', ')}
        onClick={toggle}
        className={controlClass({
          size: 'md',
          tone: 'secondary',
          hoverSurface: 'lift',
          hoverInk: 'strong',
          className: cn(
            'ml-1 h-7 min-h-7 shrink-0 self-center whitespace-nowrap bg-[color:var(--color-overlay-1)] py-0 aria-pressed:bg-[color:var(--color-overlay-3)] aria-pressed:text-[color:var(--color-text-primary)]',
            foldsAt === 'wide' ? '@wide/page:hidden' : '@fold/page:hidden',
          ),
        })}
      >
        <PanelLeft aria-hidden size={ICON_SIZE.lg} />
        {alarm ? <span aria-hidden data-testid="page-list-alarm" className="size-1.5 shrink-0 rounded-full bg-[color:var(--color-status-warning)]" /> : null}
        {t(name)}
        {count === null ? null : <span className="tabular-nums text-[color:var(--color-text-tertiary)]">{count}</span>}
      </button>
    </Tooltip>
  );
}
