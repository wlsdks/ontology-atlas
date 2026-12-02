import { useId } from 'react';
import { useTranslations } from 'use-intl';
import { topologyReturnAddress } from '@/entities/knowledge-graph';
import { cn } from '@/shared/lib/cn';
import { Link } from '@/shared/ui/routing/link';
import type { MapReach as Reach } from '../../model/change-digest';

const CONCEPTS_DRAWN = 8;

/** Where the period's merged changes landed on the map: one bar per recorded concept, scaled to the busiest. */
export function MapReach({ reach, changes, conceptTitle }: { reach: Reach; changes: number; conceptTitle: (id: string) => string }) {
  const t = useTranslations('changeDigest');
  const headingId = useId();
  const drawn = reach.concepts.slice(0, CONCEPTS_DRAWN);
  const busiest = drawn[0]?.changes ?? 1;
  const onMap = changes - reach.offMap;
  return <section aria-labelledby={headingId} data-testid="change-digest-map-reach" className="rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] p-[var(--card-pad)]">
    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
      <h3 id={headingId} className="text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('reach.title')}</h3>
      <p className="text-body text-[color:var(--color-text-secondary)]">{t('reach.share', { onMap, changes })}</p>
    </div>
    {drawn.length === 0
      ? <p className="mt-4 text-body text-[color:var(--color-text-tertiary)]">{t('reach.none')}</p>
      : <ol className="mt-5 grid gap-x-10 gap-y-2.5 md:grid-cols-2">
        {drawn.map(({ id, changes: count }) => <li key={id} data-reach-concept={id} className="min-w-0">
          <Link {...topologyReturnAddress(id)} className="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 rounded-card px-2 py-1.5 transition-colors hover:bg-[color:var(--color-overlay-1)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]">
            <span className="truncate text-body text-[color:var(--color-text-secondary)] group-hover:text-[color:var(--color-text-primary)]">{conceptTitle(id)}</span>
            <span className="font-mono text-label tabular-nums text-[color:var(--color-text-primary)]">{t('reach.count', { count })}</span>
            <span aria-hidden className="col-span-2 h-1.5 w-full overflow-hidden rounded-micro bg-[color:var(--color-overlay-2)]">
              <span className={cn('block h-full rounded-micro bg-[color:var(--color-text-secondary)] transition-colors group-hover:bg-[color:var(--color-indigo-accent)]')} style={{ width: `${(count / busiest) * 100}%` }} />
            </span>
          </Link>
        </li>)}
      </ol>}
    {(reach.concepts.length > CONCEPTS_DRAWN || reach.offMap > 0) && <p className="mt-4 text-label text-[color:var(--color-text-tertiary)]">
      {[reach.concepts.length > CONCEPTS_DRAWN ? t('reach.more', { count: reach.concepts.length - CONCEPTS_DRAWN }) : null, reach.offMap > 0 ? t('reach.offMap', { count: reach.offMap }) : null].filter(Boolean).join(' · ')}
    </p>}
  </section>;
}
