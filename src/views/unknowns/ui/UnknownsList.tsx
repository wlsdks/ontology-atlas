import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { OntologyMapKindGlyph } from '@/shared/ui';

import { listboxOptionId } from '@/shared/lib/list-rows/listbox-option-id';
import { labelOf, type ConceptLabel } from '../model/concept-labels';
import { unknownKey, type ConceptUnknowns } from '../model/unknown-figures';

/**
 * One figure's rows under each concept's title. One tab stop: the list holds focus and Up and Down
 * move the selection, which the detail beside it follows.
 */
export function UnknownsList({
  groups,
  labels,
  label,
  selectedKey,
  onSelect,
}: {
  groups: readonly ConceptUnknowns[];
  labels: ReadonlyMap<string, ConceptLabel>;
  label: string;
  selectedKey: string | null;
  onSelect: (key: string) => void;
}) {
  const t = useTranslations('unknowns');
  const keys = groups.flatMap((group) => group.rows.map(unknownKey));
  const move = (step: number) => {
    if (keys.length === 0) return;
    const at = selectedKey === null ? -1 : keys.indexOf(selectedKey);
    const next = keys[Math.min(keys.length - 1, Math.max(0, at + step))]!;
    onSelect(next);
    document.getElementById(listboxOptionId('unknown', next))?.scrollIntoView({ block: 'nearest' });
  };
  return (
    <div
      role="listbox"
      tabIndex={0}
      aria-label={label}
      aria-activedescendant={selectedKey ? listboxOptionId('unknown', selectedKey) : undefined}
      data-testid="unknowns-list"
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          move(event.key === 'ArrowDown' ? 1 : -1);
        }
      }}
      className="group/unknowns-list flex min-w-0 flex-col gap-4 self-start focus-visible:outline-hidden"
    >
      {groups.map((group) => {
        const concept = labelOf(labels, group.slug);
        return (
          <div key={group.slug} role="group" aria-label={concept.title} className="flex min-w-0 flex-col gap-1">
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
                  data-testid="unknowns-row"
                  data-unknown-key={key}
                  onClick={() => onSelect(key)}
                  className={cn(
                    'cursor-default scroll-mt-24 scroll-mb-4 rounded-chip px-2 py-2 text-body text-[color:var(--color-text-primary)] transition-colors',
                    // As in the app's other listboxes, keyboard focus shows on the active option, not the list.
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
