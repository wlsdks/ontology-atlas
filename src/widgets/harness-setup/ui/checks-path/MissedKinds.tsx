import { useId, useState } from 'react';
import { useNow } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Button, RowButton, RowDisclosure } from '@/shared/ui';

import { foundBy, isOrdered, type MissedKind } from '../../model/checks-path/repeated-fixes-kinds';
import { lastLook } from '../../model/checks-path/repeated-fixes-look';
import { CELL_GAP, KIND_GRID, SUBGRID } from './checks-columns';
import { FindMissed, type MissedPlace } from './MissedPress';

type Say = (key: string, values?: Record<string, string | number>) => string;

const MINUTE_MS = 60_000;
/** Fewer than a stage's own groups: what the stage runs stands below, and must not leave the window. */
const KINDS_SHOWN = 5;
const NOTE = 'text-pretty text-body text-[color:var(--color-text-tertiary)]';

/** The key a kind's row is chosen by, beside the stage's own rows. */
export const kindKey = (kind: MissedKind) => `missed:${kind.path}`;

/**
 * The kinds of problem the checks missed, the worst first, above After merge's workflows. A row picks
 * a kind and the detail holds its one press; looking through the history again is folded below.
 */
export function MissedKinds({
  kinds,
  place,
  focusId,
  docked,
  onSelect,
  say,
}: {
  kinds: readonly MissedKind[];
  place: MissedPlace;
  /** The one row Tab reaches, a kind's or a workflow's. */
  focusId: string | null;
  docked: boolean;
  onSelect: (key: string) => void;
  say: Say;
}) {
  const today = useNow({ updateInterval: MINUTE_MS });
  const [open, setOpen] = useState(false);
  const [again, setAgain] = useState(false);
  const headingId = useId();
  const listId = useId();
  const againId = useId();
  const date = lastLook(place.docs, today);
  const agent = foundBy(place.docs);
  const foldable = kinds.length > KINDS_SHOWN;
  const pastFold = foldable && kinds.slice(KINDS_SHOWN).some((kind) => kindKey(kind) === focusId);
  const all = !foldable || open || pastFold;
  const source =
    date === null || !isOrdered(place.docs) ? say('checks.missed.today.noOverview')
    : agent === null ? say('checks.missed.countedUnnamed', { date })
    : say('checks.missed.counted', { agent, date });
  const toggle = () => {
    setOpen(!all);
    // A chosen kind past the fold would hold the list open.
    if (all && pastFold) onSelect(kindKey(kinds[0]!));
  };
  return (
    <section aria-labelledby={headingId} data-testid="checks-missed" className="flex min-w-0 flex-col border-b border-[color:var(--color-border-strong)] pt-3 pb-5">
      <div className="px-2.5">
        <h4 id={headingId} className="text-pretty text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
          {say('checks.missed.title', { count: kinds.length })}
        </h4>
        <p className={cn(NOTE, 'mt-1')}>{source}</p>
      </div>
      <div className={cn(KIND_GRID, 'pt-1')}>
        <div aria-hidden data-checks-columns className={cn(SUBGRID, 'h-8 items-end px-2.5 pb-1.5 text-label text-[color:var(--color-text-tertiary)]')}>
          <span>{say('checks.missed.column.kind')}</span>
          <span>{say('checks.missed.column.times')}</span>
        </div>
        <ul id={listId} aria-labelledby={headingId} className={SUBGRID}>
          {(all ? kinds : kinds.slice(0, KINDS_SHOWN)).map((kind) => {
            const key = kindKey(kind);
            const selected = docked && key === focusId;
            return (
              <li key={key} className={cn(SUBGRID, 'border-b border-[color:var(--color-border-soft)]')}>
                <RowButton
                  aria-haspopup={docked ? undefined : 'dialog'}
                  aria-current={selected ? 'true' : undefined}
                  active={selected}
                  tabIndex={key === focusId ? 0 : -1}
                  data-option-key={key}
                  data-checks-row="missed"
                  hoverSurface="lift"
                  size="md"
                  onClick={() => onSelect(key)}
                  className={cn(SUBGRID, 'w-full items-baseline gap-y-0', CELL_GAP)}
                >
                  <span className={cn('min-w-0 text-pretty text-body [overflow-wrap:anywhere]', selected ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>
                    {kind.title}
                  </span>
                  <span className="min-w-[2ch] justify-self-start text-right text-body tabular-nums text-[color:var(--color-text-tertiary)]">
                    <span className="sr-only">{say('checks.missed.column.times')} </span>
                    {kind.times}
                  </span>
                </RowButton>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="flex flex-wrap items-center gap-1 px-1 pt-1.5">
        {foldable ? (
          <Button variant="ghost" size="sm" data-testid="checks-missed-toggle" aria-expanded={all} aria-controls={listId} onClick={toggle}>
            {all ? say('checks.showFewer') : say('checks.showAll', { count: kinds.length })}
          </Button>
        ) : null}
        <Button variant="ghost" size="sm" data-testid="checks-missed-again" aria-expanded={again} aria-controls={againId} onClick={() => setAgain(!again)}>
          {say('checks.missed.today.more')}
        </Button>
      </div>
      <RowDisclosure open={again} id={againId} className="px-2.5 pt-3">
        <FindMissed place={place} beside say={say} />
      </RowDisclosure>
    </section>
  );
}
