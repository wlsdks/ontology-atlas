import { useLayoutEffect, useRef } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useWindowedRows } from '@/shared/lib/list-rows/use-windowed-rows';
import { OntologyMapKindGlyph } from '@/shared/ui';

import { listboxOptionId } from '@/shared/lib/list-rows/listbox-option-id';
import { labelOf, type ConceptLabel } from '../model/concept-labels';
import { unknownKey, type ConceptUnknowns } from '../model/unknown-figures';
import { adjacentKey, type UnknownsListIndex } from '../model/unknowns-list-index';

/**
 * A concept group before it is measured: its title, then the figure's average rows per concept at
 * two lines each. Too short an estimate grows the page as groups are measured, and a jump to the
 * page's end then lands above it; too tall shrinks it, and the browser holds the scroll at the end.
 */
const TITLE_ESTIMATE_PX = 28;
const ROW_ESTIMATE_PX = 60;
function groupEstimate(groupCount: number, rowCount: number): number {
  return Math.round(TITLE_ESTIMATE_PX + (groupCount === 0 ? 1 : rowCount / groupCount) * ROW_ESTIMATE_PX);
}

/** The rendered option for `key`, or null while its group is outside the window. */
function renderedOption(list: HTMLElement | null, key: string): HTMLElement | null {
  const option = document.getElementById(listboxOptionId('unknown', key));
  return option && list?.contains(option) ? option : null;
}

/**
 * One figure's rows under each concept's title. One tab stop: the list holds focus and Up and Down
 * move the selection, which the detail beside it follows. Only the concept groups in view are in
 * the DOM (`useWindowedRows`, one group per windowed row); a selection outside them is scrolled in.
 */
export function UnknownsList({
  groups,
  index,
  labels,
  label,
  selectedKey,
  onSelect,
}: {
  groups: readonly ConceptUnknowns[];
  index: UnknownsListIndex;
  labels: ReadonlyMap<string, ConceptLabel>;
  label: string;
  selectedKey: string | null;
  onSelect: (key: string) => void;
}) {
  const t = useTranslations('unknowns');
  const [range, listRef, scrollToGroup] = useWindowedRows<HTMLDivElement>({
    count: groups.length,
    estimate: groupEstimate(groups.length, index.keys.length),
  });
  const revealingRef = useRef<string | null>(null);

  // Every selection, from a key, a click or the page, ends with its option rendered and in view.
  useLayoutEffect(() => {
    revealingRef.current = null;
    if (selectedKey === null) return;
    const option = renderedOption(listRef.current, selectedKey);
    if (option) {
      option.scrollIntoView({ block: 'nearest' });
      return;
    }
    const group = index.group.get(selectedKey);
    if (group === undefined) return;
    revealingRef.current = selectedKey;
    scrollToGroup(group);
  }, [selectedKey, index, listRef, scrollToGroup]);
  // The hook brings the group in; a group taller than the viewport still needs its option shown.
  useLayoutEffect(() => {
    const key = revealingRef.current;
    const option = key === null ? null : renderedOption(listRef.current, key);
    if (!option) return;
    revealingRef.current = null;
    option.scrollIntoView({ block: 'nearest' });
  });

  const selectedGroup = selectedKey === null ? undefined : index.group.get(selectedKey);
  const selectedRendered = selectedGroup !== undefined && selectedGroup >= range.start && selectedGroup < range.end;
  const move = (step: number) => {
    const next = adjacentKey(index, selectedKey, step);
    if (next !== null) onSelect(next);
  };
  return (
    <div
      ref={listRef}
      role="listbox"
      tabIndex={0}
      aria-label={label}
      aria-activedescendant={selectedKey && selectedRendered ? listboxOptionId('unknown', selectedKey) : undefined}
      data-testid="unknowns-list"
      data-window={`${range.start}-${range.end}`}
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          move(event.key === 'ArrowDown' ? 1 : -1);
        }
      }}
      style={{ paddingTop: range.before, paddingBottom: range.after }}
      className={cn(
        'group/unknowns-list flex min-w-0 flex-col gap-4 self-start rounded-chip focus-visible:outline-hidden',
        // Focus shows on the selected option; the list shows it only while no selected option is rendered.
        !selectedRendered && 'focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
      )}
    >
      {groups.slice(range.start, range.end).map((group, offset) => {
        const concept = labelOf(labels, group.slug);
        return (
          <div
            key={group.slug}
            data-row-index={range.start + offset}
            role="group"
            aria-label={concept.title}
            className="flex min-w-0 flex-col gap-1"
          >
            <p className="sticky top-15 z-10 flex min-w-0 items-center gap-1.5 bg-[color:var(--color-canvas)] px-2 py-1 text-label font-[var(--font-weight-strong)] text-[color:var(--color-text-secondary)]">
              {concept.kind ? <OntologyMapKindGlyph kind={concept.kind} size={12} className="flex-none" /> : null}
              <span className="min-w-0 truncate">{concept.title}</span>
            </p>
            {group.rows.map((row) => {
              const key = unknownKey(row);
              const selected = key === selectedKey;
              return (
                <div
                  key={key}
                  id={listboxOptionId('unknown', key)}
                  role="option"
                  aria-selected={selected}
                  aria-setsize={index.keys.length}
                  aria-posinset={(index.position.get(key) ?? 0) + 1}
                  data-testid="unknowns-row"
                  data-unknown-key={key}
                  onClick={() => onSelect(key)}
                  className={cn(
                    'cursor-default scroll-mt-24 scroll-mb-4 rounded-chip px-2 py-2 text-body text-[color:var(--color-text-primary)] transition-colors',
                    selected
                      ? 'bg-[color:var(--color-overlay-2)] group-focus-visible/unknowns-list:ring-2 group-focus-visible/unknowns-list:ring-inset group-focus-visible/unknowns-list:ring-[color:var(--color-indigo-focus-ring)]'
                      : 'hover:bg-[color:var(--color-overlay-1)]',
                  )}
                >
                  <span className="line-clamp-2 break-words">{row.statement.trim() || t('raised')}</span>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
