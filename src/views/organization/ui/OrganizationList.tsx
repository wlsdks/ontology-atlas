import { useEffect, useEffectEvent, useMemo, useRef, type ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';
import { listboxOptionId } from '@/shared/lib/list-rows/listbox-option-id';
import { useWindowedRows } from '@/shared/lib/list-rows/use-windowed-rows';
import { areaRowClass } from '@/shared/ui/surfaces/area';

import type { GroupHeading, ListGroup, ListRow } from '../model/organization-lists';

/** Rows drawn together as one windowed item; a long group is several, its heading on the first. */
const ROWS_PER_CHUNK = 12;
/** A chunk's height before it is measured: twelve two-line rows and a heading. */
const CHUNK_ESTIMATE_PX = 12 * 52 + 28;

interface ListChunk {
  key: string;
  heading: GroupHeading;
  first: boolean;
  rows: ListRow[];
}

function chunksOf(groups: readonly ListGroup[]): ListChunk[] {
  const chunks: ListChunk[] = [];
  for (const group of groups) {
    for (let start = 0; start < group.rows.length; start += ROWS_PER_CHUNK) {
      chunks.push({ key: `${group.key}\u0000${start}`, heading: group.heading, first: start === 0, rows: group.rows.slice(start, start + ROWS_PER_CHUNK) });
    }
  }
  return chunks;
}

export const ORGANIZATION_LIST_ID = 'organization-row';

/**
 * One selection's rows under their headings. One tab stop: the list holds focus, Up, Down, Home and
 * End move the selection, and the detail beside it follows. Only the rows near the view are in the
 * DOM, so a folder of thousands of documents stays a few hundred elements.
 */
export function OrganizationList({
  groups,
  labelledBy,
  selectedKey,
  revealsOnArrival,
  onSelect,
  renderHeading,
  headingLabel,
  renderRow,
}: {
  groups: readonly ListGroup[];
  /** The id of the heading that names the list. */
  labelledBy: string;
  selectedKey: string | null;
  /** The chosen row was named from elsewhere, so the list opens with it in view. */
  revealsOnArrival: boolean;
  onSelect: (key: string) => void;
  renderHeading: (heading: GroupHeading) => ReactNode;
  /** The heading's words, which name its group for assistive technology. */
  headingLabel: (heading: GroupHeading) => string;
  renderRow: (row: ListRow) => ReactNode;
}) {
  const chunks = useMemo(() => chunksOf(groups), [groups]);
  const { keys, chunkOfKey } = useMemo(() => {
    const ordered: string[] = [];
    const chunkIndex = new Map<string, number>();
    chunks.forEach((chunk, index) => {
      for (const row of chunk.rows) {
        ordered.push(row.key);
        chunkIndex.set(row.key, index);
      }
    });
    return { keys: ordered, chunkOfKey: chunkIndex };
  }, [chunks]);
  const [range, listRef, scrollToRow] = useWindowedRows<HTMLDivElement>({ count: chunks.length, estimate: CHUNK_ESTIMATE_PX, overscan: 2, initialRows: 6 });

  const moveTo = (next: string | undefined) => {
    if (next === undefined) return;
    onSelect(next);
    const chunk = chunkOfKey.get(next);
    const option = document.getElementById(listboxOptionId(ORGANIZATION_LIST_ID, next));
    if (option) option.scrollIntoView({ block: 'nearest' });
    else if (chunk !== undefined) scrollToRow(chunk);
  };
  const move = (step: number) => {
    if (keys.length === 0) return;
    const at = selectedKey === null ? -1 : keys.indexOf(selectedKey);
    moveTo(keys[Math.min(keys.length - 1, Math.max(0, at + step))]);
  };

  // A document opened from a band, or from another screen, is chosen before the list is drawn; a list
  // the person comes back to stays where they left it.
  const isDrawn = useRef(false);
  const reveal = useEffectEvent(() => {
    if (!isDrawn.current && !revealsOnArrival) {
      isDrawn.current = true;
      return;
    }
    isDrawn.current = true;
    const chunk = selectedKey === null ? undefined : chunkOfKey.get(selectedKey);
    if (selectedKey === null || chunk === undefined) return;
    const option = document.getElementById(listboxOptionId(ORGANIZATION_LIST_ID, selectedKey));
    if (option) option.scrollIntoView({ block: 'nearest' });
    else scrollToRow(chunk);
  });
  useEffect(() => reveal(), [selectedKey]);

  const selectedChunk = selectedKey === null ? undefined : chunkOfKey.get(selectedKey);
  const selectedRendered = selectedChunk !== undefined && selectedChunk >= range.start && selectedChunk < range.end;

  return (
    <div
      ref={listRef}
      role="listbox"
      tabIndex={0}
      aria-labelledby={labelledBy}
      aria-activedescendant={selectedKey && selectedRendered ? listboxOptionId(ORGANIZATION_LIST_ID, selectedKey) : undefined}
      data-testid="organization-list"
      data-window={`${range.start}-${range.end}`}
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          move(event.key === 'ArrowDown' ? 1 : -1);
        } else if (event.key === 'Home' || event.key === 'End') {
          event.preventDefault();
          moveTo(event.key === 'Home' ? keys[0] : keys.at(-1));
        }
      }}
      style={{ paddingTop: range.before, paddingBottom: range.after }}
      className={cn(
        'group/organization-list flex min-w-0 flex-col rounded-chip focus-visible:outline-hidden',
        // Focus shows on the selected option; the list shows it only while no selected option is rendered.
        !selectedRendered && 'focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
      )}
    >
      {chunks.slice(range.start, range.end).map((chunk, offset) => {
        const heading = chunk.heading ? renderHeading(chunk.heading) : null;
        return (
          <div
            key={chunk.key}
            data-row-index={range.start + offset}
            role="group"
            aria-label={chunk.heading ? headingLabel(chunk.heading) : undefined}
            className={cn('flex min-w-0 flex-col gap-1 pl-3', chunk.first && range.start + offset > 0 && 'pt-3')}
          >
            {heading && chunk.first ? (
              <div className="flex min-w-0 items-center gap-2 pr-6 pl-3 py-1.5 text-body leading-body text-[color:var(--color-text-tertiary)]">
                {heading}
              </div>
            ) : null}
            {chunk.rows.map((row) => {
              const selected = row.key === selectedKey;
              return (
                <div
                  key={row.key}
                  id={listboxOptionId(ORGANIZATION_LIST_ID, row.key)}
                  role="option"
                  aria-selected={selected}
                  data-testid="organization-row"
                  data-row-kind={row.kind}
                  data-slug={row.slug ?? undefined}
                  onClick={() => onSelect(row.key)}
                  className={cn(
                    'cursor-default scroll-my-4 px-3 py-2 text-body transition-colors',
                    areaRowClass(selected),
                    selected
                      ? 'text-[color:var(--color-text-primary)] group-focus-visible/organization-list:ring-2 group-focus-visible/organization-list:ring-inset group-focus-visible/organization-list:ring-[color:var(--color-indigo-focus-ring)]'
                      : 'text-[color:var(--color-text-secondary)] hover:bg-[color:var(--color-overlay-1)]',
                  )}
                >
                  {renderRow(row)}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
