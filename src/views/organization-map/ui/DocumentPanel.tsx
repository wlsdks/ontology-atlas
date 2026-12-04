import { Spline } from 'lucide-react';
import { useEffect, useRef, type Ref } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { OverviewAnswer, OverviewDocument } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { Button, CloseButton, controlClass } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { Link } from '@/shared/ui/routing/link';
import type { OrganizationMapDocument, OrganizationMapLink } from '@/widgets/organization-map';

import { BasisStrokeSample } from './MapKey';
import { TypeGlyphSvg } from './TypeGlyphSvg';

/** The newest ruling among an answer's claims, or `null` when nothing ruled it out. */
function ruledOutOn(answer: OverviewAnswer): string | null {
  let newest: string | null = null;
  for (const claim of answer.claims) if (claim.ruledOut && (!newest || claim.ruledOut > newest)) newest = claim.ruledOut;
  return newest;
}

/** One line meeting the pressed document, read from its side: the document at the other end and which way the line runs. */
export interface Connection {
  link: OrganizationMapLink;
  neighbour: OrganizationMapDocument;
  /** The line leaves the pressed document (it says this of the neighbour). */
  outgoing: boolean;
}

/** The pressed document's lines, leaving it first, each set in link order. */
export function connectionsOf(slug: string, links: readonly OrganizationMapLink[], documents: ReadonlyMap<string, OrganizationMapDocument>): Connection[] {
  const leaving: Connection[] = [];
  const arriving: Connection[] = [];
  for (const link of links) {
    const outgoing = link.from === slug;
    if (!outgoing && link.to !== slug) continue;
    const neighbour = documents.get(outgoing ? link.to : link.from);
    if (neighbour) (outgoing ? leaving : arriving).push({ link, neighbour, outgoing });
  }
  return [...leaving, ...arriving];
}

const CONNECTION_ROW = cn(controlClass({ shape: 'row', size: 'sm' }), 'min-w-0 gap-2 rounded-chip px-2 hover:bg-[color:var(--color-overlay-1)]');

/**
 * The pressed document at the map's right inset: its type, title and summary, each relation with
 * its answers and the claims behind them (basis as the map draws it, date, quote), where a ruling
 * set one aside, then every line meeting it (Connected), each a button that selects the document
 * at its other end, and one link that opens the document in Organization. Read-only: rulings are
 * made there. A document the overview has not read yet shows its title and lines only.
 */
export function DocumentPanel({
  mapDocument,
  document,
  connections,
  relationLabel,
  panelRef,
  takeFocus,
  onSelect,
  onClose,
  onDrawRelation,
  drawing,
  handUndo,
}: {
  mapDocument: OrganizationMapDocument;
  document: OverviewDocument | null;
  connections: readonly Connection[];
  relationLabel: (says: string) => string;
  panelRef?: Ref<HTMLElement>;
  /** Chosen by keyboard (the map's button list or a Connected row): the title takes the focus, so Tab walks the panel next. */
  takeFocus: boolean;
  onSelect: (slug: string) => void;
  onClose: () => void;
  /** Starts the pick-a-target state from this document; absent outside the app. */
  onDrawRelation?: (via: 'keyboard' | 'pointer') => void;
  /** The pick-a-target state runs from this document. */
  drawing?: boolean;
  /** The last hand write of this session touched this document: its Undo. */
  handUndo?: (() => void) | null;
}) {
  const t = useTranslations('organization');
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    if (takeFocus) titleRef.current?.focus({ preventScroll: true });
  }, [takeFocus]);
  return (
    <aside
      ref={panelRef}
      data-testid="organization-map-panel"
      aria-label={mapDocument.title}
      className="absolute bottom-4 right-4 top-4 flex w-[min(24rem,calc(100%-2rem))] flex-col overflow-hidden rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] shadow-[var(--shadow-elevation-dock-side)]"
    >
      <header className="flex items-start gap-3 border-b border-[color:var(--color-divider)] px-4 py-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex items-center gap-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">
            <TypeGlyphSvg type={mapDocument.type} size={12} />
            {t(`types.${mapDocument.type}`)}
          </span>
          <h2 ref={titleRef} tabIndex={-1} data-testid="organization-map-panel-title" className="text-body-lg leading-body-lg outline-hidden font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
            {mapDocument.title}
          </h2>
        </div>
        <CloseButton label={t('map.close')} onClick={onClose} data-testid="organization-map-panel-close" />
      </header>
      {onDrawRelation || handUndo ? (
        <div className="flex flex-col items-start gap-2 border-b border-[color:var(--color-divider)] px-4 py-3">
          {onDrawRelation ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-pressed={drawing ?? false}
              data-testid="organization-map-draw-relation"
              onClick={(event) => onDrawRelation(event.detail === 0 ? 'keyboard' : 'pointer')}
              className="atlas-touch-floor gap-2"
            >
              <Spline size={ICON_SIZE.sm} aria-hidden />
              {t('map.hand.drawRelation')}
            </Button>
          ) : null}
          {handUndo ? (
            <p data-testid="organization-map-hand-line" className="flex flex-wrap items-center gap-x-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">
              <span>{t('map.hand.handLine')}</span>
              <span aria-hidden>·</span>
              <button type="button" data-testid="organization-map-hand-undo" onClick={handUndo} className={controlClass({ shape: 'link', size: 'sm', tone: 'accent' })}>
                {t('undo')}
              </button>
            </p>
          ) : null}
        </div>
      ) : null}
      <div className="atlas-scroll-quiet flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-3">
        {document?.summary ? <p className="text-body leading-body text-[color:var(--color-text-secondary)]">{document.summary}</p> : null}
        {document?.relations.map((relation) => (
          <section key={relation.says} className="flex flex-col gap-2">
            <h3 className="text-label leading-label text-[color:var(--color-text-tertiary)]">{relationLabel(relation.says)}</h3>
            <ul className="flex flex-col gap-3">
              {relation.answers.map((answer, index) => {
                const ruledOut = ruledOutOn(answer);
                return (
                  <li key={`${answer.answer}-${index}`} data-standing={answer.standing} className={cn('flex flex-col gap-1.5', !answer.standing && 'opacity-60')}>
                    <span className="text-body leading-body text-[color:var(--color-text-primary)]">{answer.answer}</span>
                    {ruledOut ? <span className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('ruledOut', { date: ruledOut })}</span> : null}
                    <ul className="flex flex-col gap-1.5">
                      {answer.claims.map((claim, claimIndex) => (
                        <li key={claimIndex} data-basis={claim.basis} className="flex flex-col gap-0.5">
                          <span className="flex items-center gap-2 text-label leading-label text-[color:var(--color-text-tertiary)]">
                            <BasisStrokeSample basis={claim.basis} />
                            {claim.basis === 'written' ? t('map.onPaper') : t(claim.basis)}
                            <span className="tabular-nums">{claim.when}</span>
                          </span>
                          <q className="break-words text-label leading-label text-[color:var(--color-text-secondary)]">{claim.quote}</q>
                        </li>
                      ))}
                    </ul>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {connections.length > 0 ? (
          <section className="flex flex-col gap-1" data-testid="organization-map-connected">
            <h3 className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('map.connected')}</h3>
            <ul className="-mx-2 flex flex-col">
              {connections.map(({ link, neighbour, outgoing }, index) => {
                const relation = relationLabel(link.says);
                return (
                  <li key={`${link.from}-${link.says}-${link.to}-${index}`}>
                    <button
                      type="button"
                      className={CONNECTION_ROW}
                      data-testid="organization-map-connection"
                      data-neighbour={neighbour.slug}
                      aria-label={outgoing ? t('map.linkOut', { relation, title: neighbour.title }) : t('map.linkIn', { relation, title: neighbour.title })}
                      onClick={() => onSelect(neighbour.slug)}
                    >
                      <BasisStrokeSample basis={link.bases[0] ?? 'seen'} />
                      <span className={cn('max-w-[45%] flex-none truncate text-label leading-label', link.differs ? 'text-[color:var(--organization-map-differs)]' : 'text-[color:var(--color-text-tertiary)]')}>
                        {relation}
                      </span>
                      {/* Which way the line runs: it leaves this document, or arrives from the other. */}
                      <span aria-hidden className="flex-none text-label leading-label text-[color:var(--color-text-quaternary)]">{outgoing ? '→' : '←'}</span>
                      <TypeGlyphSvg type={neighbour.type} size={12} className="flex-none text-[color:var(--color-text-tertiary)]" />
                      <span className="min-w-0 flex-1 truncate text-body leading-body text-[color:var(--color-text-primary)]">{neighbour.title}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </div>
      <footer className="border-t border-[color:var(--color-divider)] px-4 py-3">
        <Link
          to="/$locale/organization/"
          search={{ view: 'list', document: mapDocument.slug }}
          data-testid="organization-map-open-in-organization"
          className={controlClass({ shape: 'link', size: 'md', tone: 'accent' })}
        >
          {t('map.openInOrganization')}
        </Link>
      </footer>
    </aside>
  );
}
