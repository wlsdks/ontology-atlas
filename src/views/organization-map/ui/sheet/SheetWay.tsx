import { Fragment, type Ref } from 'react';
import { useTranslations } from 'use-intl';

import type { Basis, OrganizationWayHop } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { CloseButton, controlClass } from '@/shared/ui';
import { DocumentMark, type OrganizationMapDocument } from '@/widgets/organization-map';

import type { WayCard, WayCardRow } from '../../model/way-card';
import { PLACE_CLOSE, PlaceCard } from './PlaceCard';

const DOCUMENT = controlClass({ shape: 'row', size: 'sm', hoverInk: 'strong', hoverSurface: 'lift', className: '-mx-2 min-h-7 w-[calc(100%+1rem)] gap-2 px-2 text-left text-body leading-body text-[color:var(--color-text-primary)]' });

/** The answered ways beside the sheet: one document a line, and between two of them the relation, its arrow in its own direction. */
export function SheetWay({ card, from, to, meets, joinsNothing, documentOf, relationLabel, basisWord, onSelect, onClose, headingRef, cardRef }: {
  card: WayCard;
  from: OrganizationMapDocument;
  to: OrganizationMapDocument;
  /** The unit both are in when nothing else joins them, and the one inside it when the other end is that unit itself. */
  meets: { outer: string; inner: string | null } | null;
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
  const title = t('map.sheet.wayTitle', { from: from.title, to: to.title });
  const facts = card.kind === 'ways' && !meets
    ? [t('map.way.ways', { count: card.rows.length }), t('map.way.hops', { count: card.hops })]
    : [];
  return (
    <PlaceCard
      label={title}
      testId="organization-map-way-card"
      cardRef={cardRef}
      header={(
        <>
          <div className="flex min-w-0 flex-1 flex-col">
            {facts.length > 0 ? (
              <p className="tabular-nums text-[color:var(--color-text-tertiary)]">
                {facts.join(', ')}
                {card.kind === 'ways' && card.differs > 0 ? <>, <span className="text-[color:var(--organization-map-differs)]">{t('map.way.differs', { count: card.differs })}</span></> : null}
              </p>
            ) : null}
            <h2 ref={headingRef} tabIndex={-1} className="break-words text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] outline-hidden [word-break:keep-all]">{title}</h2>
          </div>
          <CloseButton label={t('map.way.close')} onClick={onClose} data-testid="organization-map-way-close" className={PLACE_CLOSE} />
        </>
      )}
    >
      {meets ? (
        <p data-testid="organization-map-way-meets">{meets.inner === null ? t('map.sheet.onlyMeets', { unit: meets.outer }) : t('map.sheet.onlyInside', { outer: meets.outer, inner: meets.inner })}</p>
      ) : card.kind === 'ways' ? (
        <div className="flex flex-col gap-3">
          {card.rows.map((row, at) => <WayLines key={row.documents.join(' ')} row={row} isFirst={at === 0} documentOf={documentOf} relationLabel={relationLabel} basisWord={basisWord} onSelect={onSelect} />)}
          {card.more ? <p className="text-[color:var(--color-text-tertiary)]">{t('map.way.more')}</p> : null}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p data-testid="organization-map-way-none-line">{joinsNothing ? t('map.way.joinsNothing') : card.beyond ? t('map.way.beyond', { from: from.title, to: to.title }) : t('map.way.none', { from: from.title, to: to.title })}</p>
          {card.nearest ? (
            <div>
              <p className="text-[color:var(--color-text-tertiary)]">{t('map.way.nearest')}</p>
              {card.nearest.map((slug) => <WayDocument key={slug} document={documentOf(slug)} onSelect={onSelect} />)}
            </div>
          ) : null}
        </div>
      )}
    </PlaceCard>
  );
}

/** One way; a further one begins where it parts from a way above it. */
function WayLines({ row, isFirst, documentOf, relationLabel, basisWord, onSelect }: { row: WayCardRow; isFirst: boolean; documentOf: (slug: string) => OrganizationMapDocument | null; relationLabel: (says: string) => string; basisWord: (basis: Basis) => string; onSelect: (slug: string) => void }) {
  const from = Math.max(0, row.partsAt);
  return (
    <ol data-testid="organization-map-way-row" className={isFirst ? undefined : 'border-t border-[color:var(--color-divider)] pt-3'}>
      {row.documents.slice(from).map((slug, at) => {
        const hop = at === 0 ? null : row.hops[from + at - 1];
        return (
          <Fragment key={slug}>
            {hop ? <Hop hop={hop} relationLabel={relationLabel} basisWord={basisWord} /> : null}
            <li><WayDocument document={documentOf(slug)} onSelect={onSelect} /></li>
          </Fragment>
        );
      })}
    </ol>
  );
}

function WayDocument({ document, onSelect }: { document: OrganizationMapDocument | null; onSelect: (slug: string) => void }) {
  if (!document) return null;
  return (
    <button type="button" data-testid="organization-map-way-document" data-slug={document.slug} onClick={() => onSelect(document.slug)} className={DOCUMENT}>
      <DocumentMark type={document.type} size={18} />
      <span className="min-w-0 truncate font-[var(--font-weight-emphasis)]" title={document.title}>{document.title}</span>
    </button>
  );
}

function Hop({ hop, relationLabel, basisWord }: { hop: OrganizationWayHop; relationLabel: (says: string) => string; basisWord: (basis: Basis) => string }) {
  const t = useTranslations('organization');
  const relation = relationLabel(hop.says);
  return (
    <li data-testid="organization-map-way-hop" data-differs={hop.differs || undefined} className={`flex gap-2 py-0.5 pl-1 ${hop.differs ? 'text-[color:var(--organization-map-differs)]' : 'text-[color:var(--color-text-tertiary)]'}`}>
      <span aria-hidden className="w-2.5 flex-none text-center">{hop.forward ? '↓' : '↑'}</span>
      <span aria-hidden className="pl-2">{hop.differs ? '≠ ' : ''}{relation}</span>
      <span className="sr-only">{t('map.way.hop', { relation, basis: hop.basis ? basisWord(hop.basis) : t('map.way.noBasis') })}</span>
    </li>
  );
}
