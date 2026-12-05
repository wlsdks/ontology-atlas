import { Fragment, useId, type Ref } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { Basis, OrganizationWayHop } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { CloseButton, controlClass } from '@/shared/ui';
import { linkStroke, TypeGlyphSvg, type OrganizationMapDocument } from '@/widgets/organization-map';

import type { WayCard as WayCardModel, WayCardRow } from '../model/way-card';
import { DiffersMark } from './DiffersMark';
import { BasisStrokeSample } from './MapKey';

/** A document's name in the card: a button that selects it, cut to one line. */
const DOCUMENT_BUTTON = controlClass({ shape: 'row', size: 'sm', hoverInk: 'strong', hoverSurface: 'lift', className: 'min-h-8 min-w-0 max-w-[12rem] gap-1.5 px-1.5 text-[color:var(--color-text-primary)]' });
const ROW_CELL = 'flex h-11 min-w-0 items-center';

/**
 * The answered ways, at the top of the map: a head that says how many ways, how many steps, and
 * the weakest basis on the best way in words; then one row per way, every row the same columns so
 * equal steps stand under each other. Between two documents, the relation's word sits over a short
 * stroke in its basis pattern, its arrowhead in the link's own direction. The best way is written
 * out; another row leaves blank what it shares from the start with a row above and begins with the
 * branch mark where it parts. With no way, one sentence, and the document nearest each side.
 */
export function WayCard({
  card,
  from,
  to,
  joinsNothing,
  documentOf,
  relationLabel,
  basisWord,
  onSelect,
  onClose,
  headingRef,
  cardRef,
}: {
  card: WayCardModel;
  from: OrganizationMapDocument;
  to: OrganizationMapDocument;
  /** The folder has no line at all. */
  joinsNothing: boolean;
  documentOf: (slug: string) => OrganizationMapDocument | null;
  relationLabel: (says: string) => string;
  basisWord: (basis: Basis) => string;
  onSelect: (slug: string) => void;
  onClose: () => void;
  headingRef?: Ref<HTMLHeadingElement>;
  cardRef?: Ref<HTMLElement>;
}) {
  const t = useTranslations('organization');
  const headingId = useId();
  const name = (slug: string) => documentOf(slug)?.title ?? slug;
  return (
    <section
      ref={cardRef}
      aria-labelledby={headingId}
      data-testid="organization-map-way-card"
      data-kind={card.kind}
      className="pointer-events-auto flex max-h-[calc(100%-1.5rem)] max-w-full flex-col overflow-hidden rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-elevated)] shadow-[var(--shadow-elevation-2)]"
    >
      <header className={cn('flex min-h-11 flex-none items-center gap-3 py-1.5 pl-4 pr-1.5', (card.kind === 'ways' || card.nearest) && 'border-b border-[color:var(--color-divider)]')}>
        <h2 id={headingId} ref={headingRef} tabIndex={-1} className="min-w-0 truncate text-body leading-body outline-none">
          <span className="sr-only">{t('map.way.label', { from: from.title, to: to.title })}. </span>
          {card.kind === 'ways' ? (
            <span className="font-[var(--font-weight-strong)]">{t('map.way.ways', { count: card.rows.length })}</span>
          ) : null}
        </h2>
        {card.kind === 'ways' ? (
          <p data-testid="organization-map-way-head" className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5 text-label leading-label text-[color:var(--color-text-secondary)]">
            <span className="tabular-nums">{t('map.way.hops', { count: card.hops })}</span>
            <span data-testid="organization-map-way-weakest" data-basis={card.weakest ?? 'none'} className="flex items-center gap-1.5">
              {t.rich(card.rows.length === 1 ? 'map.way.weakestOne' : 'map.way.weakest', {
                basis: () => (
                  <>
                    {card.weakest ? <BasisStrokeSample basis={card.weakest} /> : null}
                    <span className="font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{card.weakest ? basisWord(card.weakest) : t('map.way.noBasis')}</span>
                  </>
                ),
              })}
            </span>
            {card.differs > 0 ? (
              <span className="flex items-center gap-1 text-[color:var(--organization-map-differs)]">
                <DiffersMark />
                {t('map.way.differs', { count: card.differs })}
              </span>
            ) : null}
          </p>
        ) : (
          <p data-testid="organization-map-way-none-line" className="min-w-0 flex-1 text-body leading-body text-[color:var(--color-text-primary)]">
            {joinsNothing ? t('map.way.joinsNothing') : card.beyond ? t('map.way.beyond', { from: from.title, to: to.title }) : t('map.way.none', { from: from.title, to: to.title })}
          </p>
        )}
        <CloseButton label={t('map.way.close')} onClick={onClose} data-testid="organization-map-way-close" />
      </header>
      {card.kind === 'ways' ? (
        <div className="min-h-0 overflow-auto px-3 py-2">
          <div
            role="list"
            className="grid items-center"
            style={{ gridTemplateColumns: columns(card.hops) }}
          >
            {card.rows.map((row, index) => (
              <WayRow key={row.documents.join('\u0000')} row={row} first={index === 0} name={name} documentOf={documentOf} relationLabel={relationLabel} basisWord={basisWord} onSelect={onSelect} ends={[from.slug, to.slug]} />
            ))}
          </div>
          {card.more ? <p className="px-1.5 pt-1 text-label leading-label text-[color:var(--color-text-tertiary)]">{t('map.way.more')}</p> : null}
        </div>
      ) : (
        card.nearest ? (
          <p data-testid="organization-map-way-none" className="flex items-center gap-x-2 whitespace-nowrap px-4 py-2 text-label leading-label text-[color:var(--color-text-tertiary)]">
            <span>{t('map.way.nearest')}</span>
            {card.nearest.map((slug) => {
              const document = documentOf(slug);
              return document ? <DocumentButton key={slug} document={document} strong={false} onSelect={onSelect} /> : null;
            })}
          </p>
        ) : null
      )}
    </section>
  );
}

/** A document column, then a hop column, as many times as the ways take steps, then the last document. */
function columns(hops: number): string {
  return `${'max-content minmax(5rem, max-content) '.repeat(hops)}max-content`;
}

function WayRow({
  row,
  first,
  name,
  documentOf,
  relationLabel,
  basisWord,
  onSelect,
  ends,
}: {
  row: WayCardRow;
  first: boolean;
  name: (slug: string) => string;
  documentOf: (slug: string) => OrganizationMapDocument | null;
  relationLabel: (says: string) => string;
  basisWord: (basis: Basis) => string;
  onSelect: (slug: string) => void;
  ends: readonly [string, string];
}) {
  return (
    <div role="listitem" data-testid="organization-map-way-row" data-first={first || undefined} className="contents">
      {row.documents.map((slug, index) => {
        const document = documentOf(slug);
        const hop = row.hops[index];
        return (
          <Fragment key={`${slug}\u0000${index}`}>
            <div className={cn(ROW_CELL, 'justify-end')}>
              {index < row.partsAt ? (
                row.rails.includes(index) ? <BranchMark rail /> : null
              ) : index === row.partsAt ? (
                <BranchMark sharedSlug={slug} sharedTitle={name(slug)} runsOn={row.branchContinues} />
              ) : document ? (
                <DocumentButton document={document} strong={ends.includes(slug)} onSelect={onSelect} />
              ) : null}
            </div>
            {hop ? <div className={ROW_CELL}>{index < row.partsAt ? null : <HopStroke hop={hop} relationLabel={relationLabel} basisWord={basisWord} />}</div> : null}
          </Fragment>
        );
      })}
    </div>
  );
}

function DocumentButton({ document, strong, onSelect }: { document: OrganizationMapDocument; strong: boolean; onSelect: (slug: string) => void }) {
  return (
    <button type="button" data-testid="organization-map-way-document" data-slug={document.slug} onClick={() => onSelect(document.slug)} className={DOCUMENT_BUTTON}>
      <TypeGlyphSvg type={document.type} size={13} className="flex-none text-[color:var(--color-text-tertiary)]" />
      <span title={document.title} className={cn('min-w-0 truncate text-body leading-body', strong && 'font-[var(--font-weight-strong)]')}>
        {document.title}
      </span>
    </button>
  );
}

/**
 * Where a row parts from a row above: a stroke down from the shared document and across to this
 * row's first step, running on down when a later row hangs from the same document. `rail`: only the
 * stroke down, through a row the branch passes.
 */
function BranchMark({ sharedSlug, sharedTitle, runsOn = false, rail = false }: { sharedSlug?: string; sharedTitle?: string; runsOn?: boolean; rail?: boolean }) {
  // The cell is 44 high; the stroke starts 10 above it, under the shared document's name, and turns
  // at the height of the steps' strokes (31).
  const down = rail ? 'M12 -10 V44' : `M12 -10 V27 Q12 31 16 31 H24${runsOn ? ' M12 27 V44' : ''}`;
  return (
    <span className="flex h-full w-6 flex-none items-stretch" data-testid={rail ? undefined : 'organization-map-way-branch'} data-slug={sharedSlug}>
      {sharedTitle ? <span className="sr-only">{sharedTitle}</span> : null}
      <svg aria-hidden width="24" height="44" viewBox="0 0 24 44" className="overflow-visible text-[color:var(--color-text-quaternary)]">
        <path d={down} fill="none" stroke="currentColor" strokeWidth="1" />
      </svg>
    </span>
  );
}

/**
 * One step: the relation's word over a stroke in the basis pattern, its arrowhead pointing the way
 * the link itself runs (an arrow here carries direction). A step whose accounts differ wears the
 * differ mark and ink.
 */
function HopStroke({ hop, relationLabel, basisWord }: { hop: OrganizationWayHop; relationLabel: (says: string) => string; basisWord: (basis: Basis) => string }) {
  const t = useTranslations('organization');
  const markerId = `way-arrow-${useId().replace(/[^\w-]/g, '')}`;
  const stroke = hop.basis ? linkStroke([hop.basis]) : 'solid';
  const label = relationLabel(hop.says);
  return (
    <span
      data-testid="organization-map-way-hop"
      data-says={hop.says}
      data-forward={hop.forward}
      data-differs={hop.differs || undefined}
      className={cn('relative flex w-full min-w-0 flex-col items-stretch px-1 pb-2.5', hop.differs ? 'text-[color:var(--organization-map-differs)]' : 'text-[color:var(--organization-map-link-lit)]')}
    >
      <span className={cn('flex items-center justify-center gap-1 truncate px-2 text-caption leading-caption', hop.differs ? '' : 'text-[color:var(--color-text-secondary)]')}>
        {hop.differs ? <DiffersMark /> : null}
        <span aria-hidden className="truncate">{label}</span>
        <span className="sr-only">{t('map.way.hop', { relation: label, basis: hop.basis ? basisWord(hop.basis) : t('map.way.noBasis') })}</span>
      </span>
      {/* Out of flow, so the word, not the stroke, sets the column's width. */}
      <svg aria-hidden height="8" className="absolute inset-x-1 bottom-0 w-[calc(100%-0.5rem)] overflow-visible">
        <defs>
          <marker id={markerId} viewBox="0 0 6 6" refX="5" refY="3" markerWidth="6" markerHeight="6" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
            <path d="M0.5 0.5 L5 3 L0.5 5.5" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
          </marker>
        </defs>
        <line
          x1="1"
          y1="4"
          x2="100%"
          y2="4"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap={stroke === 'dotted' ? 'round' : 'butt'}
          strokeDasharray={stroke === 'dashed' ? '5 4' : stroke === 'dotted' ? '0.01 4.2' : undefined}
          markerEnd={hop.forward ? `url(#${markerId})` : undefined}
          markerStart={hop.forward ? undefined : `url(#${markerId})`}
        />
      </svg>
    </span>
  );
}
