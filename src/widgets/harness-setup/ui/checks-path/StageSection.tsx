import { useId, useState, type ReactNode } from 'react';

import { Button } from '@/shared/ui';

type Say = (key: string, values?: Record<string, string | number>) => string;

/** A section shows this many rows, then Show all opens the rest in place. */
const ROWS_SHOWN = 12;

/** The line over a section: its title, one fact beside it, and at the right what the section offers. */
export function SectionHead({ id, title, fact, aside }: { id: string; title: string; fact?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex min-h-8 min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5 pb-1.5">
      <h4 id={id} className="text-pretty text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
        {title}
      </h4>
      {fact ? <span className="min-w-0 text-pretty text-body text-[color:var(--color-text-secondary)]">{fact}</span> : null}
      {aside ? <span className="ml-auto shrink-0">{aside}</span> : null}
    </div>
  );
}

/**
 * One question a stage answers, with its own title and its own columns: a row for each of `items`,
 * past `shown` behind Show all. A row the keyboard stands on past the fold keeps it open.
 */
export function StageSection<Item extends { id: string }>({
  id,
  title,
  fact,
  note,
  items,
  focusKey,
  shown = ROWS_SHOWN,
  onFold,
  renderRow,
  foot,
  say,
}: {
  id: string;
  title: string;
  fact?: ReactNode;
  /** Lines between the title and the rows. */
  note?: ReactNode;
  items: readonly Item[];
  focusKey: string | null;
  shown?: number;
  /** The fold is closing over the row the keyboard stands on; the first one takes its place. */
  onFold: (key: string) => void;
  renderRow: (item: Item) => ReactNode;
  /** Presses that stand beside Show all. */
  foot?: ReactNode;
  say: Say;
}) {
  const [unfolded, setUnfolded] = useState(false);
  const headingId = useId();
  const listId = useId();
  const foldable = items.length > shown;
  const pastFold = foldable && items.slice(shown).some((item) => item.id === focusKey);
  const all = !foldable || unfolded || pastFold;
  const toggle = () => {
    setUnfolded(!all);
    if (all && pastFold) onFold(items[0]!.id);
  };
  return (
    <section aria-labelledby={headingId} data-checks-group={id} className="flex min-w-0 flex-col">
      <SectionHead id={headingId} title={title} fact={fact} />
      {note}
      <ul id={listId} aria-labelledby={headingId} className="flex flex-col">
        {(all ? items : items.slice(0, shown)).map(renderRow)}
      </ul>
      {foldable || foot ? (
        <div className="-mx-2 flex flex-wrap items-center gap-1 pt-1.5">
          {foldable ? (
            <Button variant="ghost" size="sm" data-testid={`checks-${id}-toggle`} aria-expanded={all} aria-controls={listId} onClick={toggle}>
              {all ? say('checks.showFewer') : say('checks.showAll', { count: items.length })}
            </Button>
          ) : null}
          {foot}
        </div>
      ) : null}
    </section>
  );
}
