import { useLayoutEffect, useRef } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useWindowedRows } from '@/shared/lib/list-rows/use-windowed-rows';
import { OntologyMapKindGlyph } from '@/shared/ui';

import { listboxOptionId } from '@/shared/lib/list-rows/listbox-option-id';
import { AuthoredText } from '@/shared/ui/authored-text/authored-text';
import { labelOf, type ConceptLabel } from '../model/concept-labels';
import { figureOf, unknownKey, type ListBlock, type UnknownFigure } from '../model/unknown-figures';
import { adjacentKey, type UnknownsListIndex } from '../model/unknowns-list-index';
import { FigureMark } from './state-marks';

/**
 * A concept group before it is measured: its title, then the figure's average rows per concept at
 * two lines each. Too short an estimate grows the page as groups are measured, and a jump to the
 * page's end then lands above it; too tall shrinks it, and the browser holds the scroll at the end.
 */
const TITLE_ESTIMATE_PX = 36;
const ROW_ESTIMATE_PX = 52;
function groupEstimate(groupCount: number, rowCount: number): number {
  return Math.round(TITLE_ESTIMATE_PX + (groupCount === 0 ? 1 : rowCount / groupCount) * ROW_ESTIMATE_PX);
}

/** The rendered option for `key`, or null while its group is outside the window. */
function renderedOption(list: HTMLElement | null, key: string): HTMLElement | null {
  const option = document.getElementById(listboxOptionId('unknown', key));
  return option && list?.contains(option) ? option : null;
}

const FIGURE_LABEL = { unread: 'figureUnread', needsRun: 'figureNeedsRun', forYou: 'figureForYou' } as const;

/** The DOM id of a section's heading, so a figure's step can bring its section into view. */
export function sectionHeadingId(figure: UnknownFigure): string {
  return `unknowns-section-${figure}`;
}

/**
 * Every row, a section per figure and each concept's rows under its title. One tab stop: the list
 * holds focus and Up and Down move the selection across sections, which the detail beside it
 * follows. Only the concept blocks in view are in the DOM (`useWindowedRows`, one block per
 * windowed row); a selection outside them is scrolled in.
 */
export function UnknownsList({
  groups,
  index,
  labels,
  label,
  selectedKey,
  topKey,
  onSelect,
  domainOf,
  heightsKey,
}: {
  groups: readonly ListBlock[];
  index: UnknownsListIndex;
  labels: ReadonlyMap<string, ConceptLabel>;
  /** The title of the domain holding a concept, or `null`. */
  domainOf: (slug: string) => string | null;
  /** Names the list's measured rows for the app's run, beside its scroller's kept place. */
  heightsKey: string | null;
  label: string;
  selectedKey: string | null;
  /** A row picked as the start of its domain: it is shown at the list's top, with what follows under it. */
  topKey: string | null;
  onSelect: (key: string) => void;
}) {
  const t = useTranslations('unknowns');
  const [range, listRef, scrollToGroup] = useWindowedRows<HTMLDivElement>({
    count: groups.length,
    estimate: groupEstimate(groups.length, index.keys.length),
    heightsKey,
  });
  const revealingRef = useRef<string | null>(null);

  // Every selection, from a key, a click or the page, ends with its option rendered and in view.
  useLayoutEffect(() => {
    revealingRef.current = null;
    if (selectedKey === null) return;
    const option = renderedOption(listRef.current, selectedKey);
    if (option) {
      option.scrollIntoView({ block: selectedKey === topKey ? 'start' : 'nearest' });
      return;
    }
    const group = index.group.get(selectedKey);
    if (group === undefined) return;
    revealingRef.current = selectedKey;
    scrollToGroup(group);
  }, [selectedKey, topKey, index, listRef, scrollToGroup]);
  // The hook brings the group in; a group taller than the viewport still needs its option shown.
  useLayoutEffect(() => {
    const key = revealingRef.current;
    const option = key === null ? null : renderedOption(listRef.current, key);
    if (!option) return;
    revealingRef.current = null;
    option.scrollIntoView({ block: key === topKey ? 'start' : 'nearest' });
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
        'group/unknowns-list flex min-w-0 flex-col self-stretch rounded-chip focus-visible:outline-hidden',
        // Focus shows on the selected option; the list shows it only while no selected option is rendered.
        !selectedRendered && 'focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]',
      )}
    >
      {groups.slice(range.start, range.end).map((group, offset) => {
        const concept = labelOf(labels, group.slug);
        const domain = domainOf(group.slug);
        return (
          <div key={`${group.figure}:${group.slug}`} data-row-index={range.start + offset} className="flex min-w-0 flex-col">
          {group.section ? (
            <p
              id={sectionHeadingId(group.figure)}
              data-testid="unknowns-section"
              data-figure={group.figure}
              className={cn('flex min-w-0 items-center gap-2 pb-1', range.start + offset > 0 && 'mt-4.5')}
            >
              <FigureMark figure={group.figure} size={13} />
              <span className="text-body-lg leading-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t(FIGURE_LABEL[group.figure])}</span>
              <span className="ml-auto flex-none text-label leading-label text-[color:var(--color-text-quaternary)]">{t('sectionConcepts', { count: group.section.concepts })}</span>
            </p>
          ) : null}
          <div
            role="group"
            aria-label={concept.title}
            className="flex min-w-0 flex-col"
          >
            <p className="sticky top-0 z-10 flex h-9 min-w-0 items-center pt-2 gap-1.5 bg-[color:var(--color-canvas)] text-label leading-label">
              <OntologyMapKindGlyph kind={concept.kind ?? 'capability'} size={concept.kind === 'element' ? 11 : 12} className="flex-none text-[color:var(--color-text-tertiary)]" />
              <span className="min-w-0 truncate text-body leading-body font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">{concept.title}</span>
              {domain ? <span className="min-w-0 truncate text-[color:var(--color-text-quaternary)]">{domain}</span> : null}
              <span data-testid="unknowns-group-count" className="ml-auto flex-none font-mono tabular-nums text-[color:var(--color-text-quaternary)]">{group.rows.length}</span>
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
                    'grid cursor-default scroll-mt-24 scroll-mb-4 grid-cols-[14px_minmax(0,1fr)] gap-2 rounded-chip px-2 py-1.5 transition-colors',
                    selected
                      ? 'bg-[color:var(--color-overlay-2)] group-focus-visible/unknowns-list:ring-2 group-focus-visible/unknowns-list:ring-inset group-focus-visible/unknowns-list:ring-[color:var(--color-indigo-focus-ring)]'
                      : 'hover:bg-[color:var(--color-overlay-1)]',
                  )}
                >
                  <FigureMark figure={figureOf(row.state)} size={12} className="mt-1" />
                  <span className={cn('line-clamp-2 break-words text-body leading-body', selected ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>
                    {row.statement.trim() ? <AuthoredText text={row.statement} codeClassName="font-mono text-label text-[color:var(--color-text-secondary)]" /> : t('raised')}
                  </span>
                </div>
              );
            })}
          </div>
          </div>
        );
      })}
    </div>
  );
}
