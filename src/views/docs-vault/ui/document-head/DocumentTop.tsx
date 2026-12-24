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
import { DocumentHead } from '@/widgets/docs-vault';
import { topologyAddressForDoc } from '../../lib/doc-addresses/topology-address-for-doc';
import { useDayFormat } from '@/shared/lib/locale-text/use-day-format';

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
    <DocumentHead
      path={`${doc.slug}.md`}
      title={title}
      titleAnchor={titleAnchor}
      actions={actions}
      testIds={{ head: 'docs-reading-head', path: 'docs-editor-path', title: 'docs-reading-title' }}
    >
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
    </DocumentHead>
  );
}
