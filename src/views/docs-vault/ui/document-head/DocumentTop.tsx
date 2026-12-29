import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { isWikiPage, type FolderProject, type VaultDoc } from '@/entities/docs-vault';
import { useOntologyKindLabel } from '@/entities/ontology-class';
import { useVaultDocDates } from '@/features/vault-ontology';
import { cn } from '@/shared/lib/cn';
import { isAutomationSlug } from '@/shared/lib/vault-folder/folder-contents';
import { isOrganizationDocumentSlug } from '@/shared/lib/vault-folder/organization-template';
import { CONNECT_STAGE_LINK_CLASS } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { DocumentHead, DocumentPath, type DocumentPlace } from '@/widgets/docs-vault';
import { topologyAddressForDoc } from '../../lib/doc-addresses/topology-address-for-doc';
import { useDayFormat } from '@/shared/lib/locale-text/use-day-format';

/** Why a document is not on the map, as a message key; `null` for one that is there. */
export function offMapReason(doc: VaultDoc, projects: readonly FolderProject[]) {
  if (topologyAddressForDoc(doc, projects)) return null;
  // These carry no `kind:` by contract, so none of them is asked for one.
  if (isWikiPage(doc)) return 'wiki' as const;
  if (isOrganizationDocumentSlug(doc.slug)) return 'organization' as const;
  if (isAutomationSlug(doc.slug)) return 'automation' as const;
  const kind = doc.frontmatter?.kind;
  return typeof kind === 'string' && kind.trim() !== '' ? 'kind' as const : 'noKind' as const;
}

interface Props {
  doc: VaultDoc;
  title: string;
  /** The id of the text's own first heading, which `title` stands for. */
  titleAnchor?: string;
  projects: readonly FolderProject[];
  place: DocumentPlace;
  /** Opens the document this one belongs to. */
  onOpenHolder: (slug: string) => void;
  propertyCount: number;
  /** What the person may do with the file, at the right end of its line. */
  actions?: ReactNode;
  onOpenProperties: () => void;
  /** Opens the form that gives a document its kind; absent where the folder takes no write. */
  onChooseKind?: () => void;
  /** The page's own way back already leads there. */
  wayBackIsMap: boolean;
}

/** Where a document stands on the map, its name, its file, and the few facts a reader weighs it by. */
export function DocumentTop({ doc, title, titleAnchor, projects, place, onOpenHolder, propertyCount, actions, onOpenProperties, onChooseKind, wayBackIsMap }: Props) {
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
      place={place}
      holder={<HolderName holder={place.holder} onOpen={onOpenHolder} />}
      title={title}
      titleAnchor={titleAnchor}
      actions={actions}
      testIds={{ head: 'docs-reading-head', title: 'docs-reading-title' }}
    >
      {kind && offMap === null ? (
        <span data-testid="doc-map-evidence" data-in-graph="true" data-kind={kind} className="flex-none">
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
      <DocumentPath path={`${doc.slug}.md`} testId="docs-editor-path" />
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

/** What the document belongs to, by name; a press opens it when the folder has a document for it. */
function HolderName({ holder, onOpen }: { holder: DocumentPlace['holder']; onOpen: (slug: string) => void }) {
  const t = useTranslations('docsVault.documentHead');
  const kindLabel = useOntologyKindLabel();
  if (!holder) return null;
  const { slug, name } = holder;
  const says = t('holder', { kind: kindLabel(holder.kind), name });
  if (slug === null) return <p data-testid="doc-holder" title={says} className="truncate">{name}</p>;
  return (
    <button type="button" data-testid="doc-holder" title={says} aria-label={says} onClick={() => onOpen(slug)} className={cn(CONNECT_STAGE_LINK_CLASS, 'max-w-full')}>
      <span className="truncate">{name}</span>
    </button>
  );
}
