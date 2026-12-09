import { useMemo } from 'react';
import { useTranslations } from 'use-intl';

import { OntologyMapKindGlyph } from '@/shared/ui';

import { busiestConcepts } from '../model/concept-summary';
import { labelOf, type ConceptLabel } from '../model/concept-labels';
import type { ConceptUnknowns } from '../model/unknown-figures';

/** Concepts named in the index; the list below holds every one. */
const CONCEPTS_SHOWN = 10;

/**
 * Which concepts hold the most lines, each a way into its first line in the list. Drawn only where
 * the flow stands as its own column.
 */
export function UnknownsConceptIndex({
  groups,
  labels,
  selectedSlug,
  onPick,
}: {
  groups: readonly ConceptUnknowns[];
  labels: ReadonlyMap<string, ConceptLabel>;
  selectedSlug: string | null;
  onPick: (group: ConceptUnknowns) => void;
}) {
  const t = useTranslations('unknowns');
  const { top, rest } = useMemo(() => busiestConcepts(groups, CONCEPTS_SHOWN), [groups]);
  if (top.length === 0) return null;
  const most = top[0]!.rows.length;
  return (
    <nav aria-label={t('conceptsHeading')} data-testid="unknowns-concept-index" className="flex min-w-0 flex-col gap-2">
      <p className="text-label leading-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-tertiary)]">{t('conceptsHeading')}</p>
      <ul className="-mx-2 flex min-w-0 flex-col">
        {top.map((group) => {
          const concept = labelOf(labels, group.slug);
          return (
            <li key={group.slug} className="min-w-0">
              <button
                type="button"
                aria-current={group.slug === selectedSlug || undefined}
                onClick={() => onPick(group)}
                className="grid w-full min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-chip px-2 py-1.5 text-left hover:bg-[color:var(--color-overlay-1)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] aria-[current]:bg-[color:var(--color-overlay-2)]"
              >
                <span className="flex min-w-0 items-center gap-1.5 text-body leading-body text-[color:var(--color-text-secondary)]">
                  {concept.kind ? <OntologyMapKindGlyph kind={concept.kind} size={12} className="flex-none" /> : null}
                  <span className="min-w-0 truncate">{concept.title}</span>
                </span>
                <span className="text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{group.rows.length}</span>
                {/* The share of the busiest concept's lines: a neutral track and one bar. */}
                <span aria-hidden className="col-span-2 h-1 overflow-hidden rounded-micro bg-[color:var(--color-overlay-2)]">
                  <span className="block h-full rounded-micro bg-[color:var(--color-text-quaternary)]" style={{ width: `${(group.rows.length / most) * 100}%` }} />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {rest > 0 ? <p className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('conceptsMore', { count: rest })}</p> : null}
    </nav>
  );
}
