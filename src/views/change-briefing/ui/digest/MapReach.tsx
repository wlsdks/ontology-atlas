import { useId, useState } from 'react';
import { useTranslations } from 'use-intl';
import { OPENED_FROM_REVIEW, docsVaultAddress } from '@/entities/docs-vault';
import { topologyReturnAddress } from '@/entities/knowledge-graph';
import { cn } from '@/shared/lib/cn';
import { Button, RowButton } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { Link } from '@/shared/ui/routing/link';
import { reasonIn, titleWithoutHead, type DigestChange, type MapReach as Reach } from '../../model/change-digest';
import { useMarkReason } from '../mark-reason';

/** Cards drawn before Show more; with the outside card they fill two rows of three. */
const CONCEPTS_DRAWN = 5;
const CHANGES_LISTED = 3;
const CARD_FRAME = 'flex min-w-0 flex-col rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] p-[var(--card-pad)]';
const ACTION = controlClass({ shape: 'chip', size: 'sm', hoverSurface: 'lift', hoverInk: 'strong', className: 'border-[color:var(--color-border-soft)]' });

interface MapReachProps {
  reach: Reach;
  conceptTitle: (id: string) => string;
  conceptDomain: (id: string) => string | null;
  formatTime: (committedAt: string) => string;
  onReveal: (hash: string) => void;
  onSeeAll: () => void;
}

/**
 * The period's changes by what they touched on the map: one card per recorded concept, busiest
 * first, with its newest changes and the two next steps (the concept on the map, its document),
 * then one card for the changes no concept cites. A mark no path backs says what it rests on. Nothing is drawn when only documents changed.
 */
export function MapReach({ reach, conceptTitle, conceptDomain, formatTime, onReveal, onSeeAll }: MapReachProps) {
  const t = useTranslations('changeDigest');
  const why = useMarkReason();
  const headingId = useId();
  const [expanded, setExpanded] = useState(false);
  const drawn = expanded ? reach.concepts : reach.concepts.slice(0, CONCEPTS_DRAWN);
  const hidden = reach.concepts.length - drawn.length;
  const cards = drawn.length + (reach.offMap.length ? 1 : 0);
  if (cards === 0) return null;
  return <section aria-labelledby={headingId} data-testid="change-digest-map-reach" className="space-y-3">
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
      <h3 id={headingId} className="text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('reach.title')}</h3>
      {drawn.length > 0 && <p className="text-body text-[color:var(--color-text-secondary)]">{t('reach.caption')}</p>}
    </div>
    <ul className={cn('grid gap-4', cards >= 2 && 'grid-cols-2', cards >= 3 && '2xl:grid-cols-3')}>
      {drawn.map(({ id, reason, changes }) => {
        const sentence = why.sentence(reason);
        const title = conceptTitle(id);
        const domain = conceptDomain(id);
        return <li key={id} data-reach-concept={id} className={CARD_FRAME}>
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              {domain && <p className="truncate text-label text-[color:var(--color-text-tertiary)]">{domain}</p>}
              <h4 className="truncate text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]" title={title}>{title}</h4>
            </div>
            <span className="shrink-0 font-mono text-label tabular-nums text-[color:var(--color-text-secondary)]">{t('reach.count', { count: changes.length })}</span>
          </div>
          {sentence ? <p data-testid="mark-reason" className="mt-2 text-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere] [word-break:keep-all]">{sentence}</p> : null}
          <ChangeLines concept={id} changes={changes} formatTime={formatTime} onReveal={onReveal} />
          <div className="mt-auto flex flex-wrap gap-2 pt-4">
            <Link {...topologyReturnAddress(id)} aria-label={t('reach.showOnMapLabel', { concept: title })} className={ACTION}>{t('reach.showOnMap')}</Link>
            <Link {...docsVaultAddress({ slug: id, via: OPENED_FROM_REVIEW })} aria-label={t('reach.openDocumentLabel', { concept: title })} className={ACTION}>{t('reach.openDocument')}</Link>
          </div>
        </li>;
      })}
      {reach.offMap.length > 0 && <li data-reach-off-map className={CARD_FRAME}>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h4 className="text-body-lg font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('reach.offMap')}</h4>
            <p className="mt-1 text-body text-[color:var(--color-text-secondary)]">{t('reach.offMapBody')}</p>
          </div>
          <span className="shrink-0 font-mono text-label tabular-nums text-[color:var(--color-text-secondary)]">{t('reach.count', { count: reach.offMap.length })}</span>
        </div>
        <ChangeLines changes={reach.offMap} formatTime={formatTime} onReveal={onReveal} />
        <div className="mt-auto pt-4">
          <button type="button" className={ACTION} onClick={onSeeAll}>{t('reach.seeAll')}</button>
        </div>
      </li>}
    </ul>
    {hidden > 0 && <Button variant="ghost" size="sm" onClick={() => setExpanded(true)}>{t('reach.showMore', { count: hidden })}</Button>}
  </section>;
}

function ChangeLines({ concept, changes, formatTime, onReveal }: { concept?: string; changes: readonly DigestChange[]; formatTime: (committedAt: string) => string; onReveal: (hash: string) => void }) {
  const t = useTranslations('changeDigest');
  const why = useMarkReason();
  const rest = changes.length - CHANGES_LISTED;
  return <div className="mt-3">
    <ul className="-mx-2">
      {changes.slice(0, CHANGES_LISTED).map(change => {
        const title = titleWithoutHead(change.commit.subject, change.commit.message);
        const reason = concept === undefined ? null : reasonIn(change, concept);
        const short = reason && why.short(reason);
        return <li key={change.commit.hash}>
          <RowButton hoverSurface="lift" hoverInk="strong" data-reach-change={change.commit.hash} aria-label={t('reach.change', { title })} title={title} onClick={() => onReveal(change.commit.hash)}
            className="min-h-8 min-w-0 gap-3 rounded-card px-2 py-1">
            <span className="w-14 shrink-0 whitespace-nowrap font-mono text-label tabular-nums text-[color:var(--color-text-tertiary)]">{formatTime(change.commit.committedAt)}</span>
            <span className="min-w-0 flex-1 truncate text-body text-[color:var(--color-text-secondary)]">{title}</span>
            {short ? <span className="shrink-0 text-label text-[color:var(--color-text-tertiary)]">{short}</span> : null}
          </RowButton>
        </li>;
      })}
    </ul>
    {rest > 0 && <p className="mt-1 text-label text-[color:var(--color-text-tertiary)]">{t('reach.moreChanges', { count: rest })}</p>}
  </div>;
}
