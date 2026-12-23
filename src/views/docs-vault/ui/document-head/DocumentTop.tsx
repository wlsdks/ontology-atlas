import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { isWikiPage, type FolderProject, type VaultDoc } from '@/entities/docs-vault';
import { useOntologyKindLabel } from '@/entities/ontology-class';
import { useVaultDocDates } from '@/features/vault-ontology';
import { cn } from '@/shared/lib/cn';
import { isOrganizationDocumentSlug } from '@/shared/lib/vault-folder/organization-template';
import { CONNECT_STAGE_LINK_CLASS } from '@/shared/ui';
import { OntologyMapKindGlyph } from '@/shared/ui/ontology-node/map-kind-glyph';
import { Link } from '@/shared/ui/routing/link';
import { topologyAddressForDoc } from '../../lib/doc-addresses/topology-address-for-doc';
import { useDayFormat } from '../../lib/use-day-format';

/** The column every part of a document stands in: the text's own width and gutters. */
export const DOCUMENT_COLUMN = 'mx-auto max-w-[var(--measure-doc-column)] px-[var(--measure-doc-gutter)]';

/** Why a document is not on the map, as a message key; `null` for one that is there. */
export function offMapReason(doc: VaultDoc, projects: readonly FolderProject[]) {
  if (topologyAddressForDoc(doc, projects)) return null;
  // A wiki page and an organization document carry no `kind:` by contract, so neither is asked for one.
  if (isWikiPage(doc)) return 'wiki' as const;
  if (isOrganizationDocumentSlug(doc.slug)) return 'organization' as const;
  const kind = doc.frontmatter?.kind;
  return typeof kind === 'string' && kind.trim() !== '' ? 'kind' as const : 'noKind' as const;
}

interface Props {
  doc: VaultDoc;
  title: string;
  /** The id of the text's own first heading, which `title` stands for. */
  titleAnchor?: string;
  projects: readonly FolderProject[];
  domainName: string | null;
  propertyCount: number;
  /** What the person may do with the file, at the right end of its line. */
  actions?: ReactNode;
  onOpenProperties: () => void;
  /** Opens the form that gives a document its kind; absent where the folder takes no write. */
  onChooseKind?: () => void;
  /** The page's own way back already leads there. */
  wayBackIsMap: boolean;
}

/** A document's file, its name, and the few facts a reader weighs it by. */
export function DocumentTop({ doc, title, titleAnchor, projects, domainName, propertyCount, actions, onOpenProperties, onChooseKind, wayBackIsMap }: Props) {
  const t = useTranslations('docsVault.documentHead');
  const kindLabel = useOntologyKindLabel();
  const formatDay = useDayFormat();
  const dates = useVaultDocDates();
  // Nothing while Git is asked: a fresh clone's file date says today, whatever the document's age.
  const changedAt = dates.index.get(doc.slug) ?? (dates.reading ? null : doc.updatedAt);
  const mapAddress = topologyAddressForDoc(doc, projects);
  const kind = typeof doc.frontmatter?.kind === 'string' ? doc.frontmatter.kind.trim() : '';
  const offMap = offMapReason(doc, projects);
  return (
    <header data-testid="docs-reading-head" className={cn(DOCUMENT_COLUMN, 'pt-7')}>
      <div className="flex min-h-8 items-center gap-4">
        <p data-testid="docs-editor-path" title={`${doc.slug}.md`} className="min-w-0 flex-1 truncate font-mono text-label leading-label text-[color:var(--color-text-tertiary)]">
          {doc.slug}.md
        </p>
        {actions}
      </div>
      <h1
        id={titleAnchor}
        data-testid="docs-reading-title"
        className="mt-1.5 text-balance text-display leading-[1.875rem] font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]"
      >
        {title}
      </h1>
      <div className="mt-2 flex min-w-0 items-center gap-4 whitespace-nowrap text-body leading-body text-[color:var(--color-text-tertiary)]">
        {kind && offMap === null ? (
          <span data-testid="doc-map-evidence" data-in-graph="true" data-kind={kind} className="flex flex-none items-center gap-1.5">
            <OntologyMapKindGlyph kind={kind} size={12} className="flex-none" />
            {kindLabel(kind)}
          </span>
        ) : offMap !== null ? (
          <span data-testid="doc-map-evidence" data-in-graph="false" className="flex-none">{t('offMap')}</span>
        ) : null}
        {offMap === 'noKind' && onChooseKind ? (
          <button type="button" data-testid="doc-choose-kind" onClick={onChooseKind} className={cn(CONNECT_STAGE_LINK_CLASS, 'flex-none')}>
            {t('chooseKind')}
          </button>
        ) : null}
        {domainName ? <span data-testid="doc-domain" title={domainName} className="min-w-0 truncate">{domainName}</span> : null}
        {changedAt !== null ? (
          <span data-testid="doc-record-time" title={t('changedTitle', { day: formatDay(new Date(changedAt)) })} className="flex-none tabular-nums">
            {formatDay(new Date(changedAt))}
          </span>
        ) : null}
        <button
          type="button"
          data-testid="doc-frontmatter-summary"
          aria-haspopup="dialog"
          onClick={onOpenProperties}
          className={cn(CONNECT_STAGE_LINK_CLASS, 'flex-none')}
        >
          {t('properties', { count: propertyCount })}
        </button>
        {mapAddress && !wayBackIsMap ? (
          <Link {...mapAddress} data-testid="doc-map-open" className={cn(CONNECT_STAGE_LINK_CLASS, 'ml-auto flex-none')}>
            {t('showOnMap')}
          </Link>
        ) : null}
      </div>
    </header>
  );
}
