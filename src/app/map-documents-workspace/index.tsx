import { useNavigate } from '@tanstack/react-router';
import { useTranslations } from 'use-intl';

import { useLocalVaultState, useMapAddress } from '@/entities/vault-session';
import { DESTINATION_ICON } from '@/shared/config/destinations';
import { usePageFolds } from '@/shared/lib/navigation/use-page-folds';
import { useMediaQuery } from '@/shared/lib/use-media-query';
import type { LibrarySearch } from '@/shared/lib/navigation/screen-searches';
import { isOrganizationFolder, plainDocumentCount } from '@/shared/lib/vault-folder/folder-contents';
import { selectOpenVaultHandle } from '@/shared/lib/vault-folder/select-open-vault-handle';
import { PageHeaderBar, controlClass } from '@/shared/ui';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { DocsVaultPage } from '@/views/docs-vault';
import { LibraryConstellations } from '@/views/library';

import { documentReturn } from './document-return';
import styles from './map-documents-workspace.module.css';

type DocumentsView = 'documents' | 'sets';

const ROOMY = '(min-width: 1024px)';

const RETURN = {
  review: { label: 'backToReview', icon: DESTINATION_ICON.changes },
  needsYou: { label: 'backToNeedsYou', icon: DESTINATION_ICON.forYou },
  wiki: { label: 'backToWiki', icon: DESTINATION_ICON.library },
  domains: { label: 'backToDomains', icon: DESTINATION_ICON.projects },
  map: { label: 'backToMap', icon: DESTINATION_ICON.map },
} as const;

/**
 * The map's Documents view: the concept documents as a list and text, or the saved concept sets.
 * The way back names the screen a document was opened from: the map, with its concept selected,
 * Review, Needs you, the Wiki or Domains.
 */
export function MapDocumentsWorkspace({ search }: { search: LibrarySearch }) {
  const t = useTranslations('docsVault.workspace');
  const navigate = useNavigate({ from: '/$locale' });
  const vault = useLocalVaultState('handle', 'manifest', 'status');
  const handle = selectOpenVaultHandle(vault.status, vault.handle);
  // An organization holds no concept, so it has neither concept documents nor sets of them.
  const organizationFolder = isOrganizationFolder(vault.manifest);
  const view: DocumentsView = organizationFolder ? 'documents' : search.ontologyView ?? 'documents';
  const back = documentReturn(search.via, useMapAddress(), organizationFolder);
  const { label: backLabel, icon: backIcon } = RETURN[back.to];
  const selectView = (next: DocumentsView) => {
    void navigate({ to: '/$locale/docs/', search: { ...search, ontologyView: next }, hash: true, resetScroll: false });
  };

  // The title bar holds both on a page wider than the fold line; under it the views keep a row of their own.
  const folds = usePageFolds();
  const roomy = useMediaQuery(ROOMY) && !folds;
  const views = organizationFolder ? undefined : (
    <SegmentedControl<DocumentsView> value={view} onChange={selectView}
      ariaLabel={t('views')} size="lg" testId="map-documents-views"
      options={[
        { value: 'documents', label: plainDocumentCount(vault.manifest) > 0 ? t('allDocuments') : t('conceptDocuments'), testId: 'map-documents-concepts' },
        { value: 'sets', label: t('conceptSets'), testId: 'map-documents-sets' },
      ]} />
  );
  const wayBack = (
    <Link
      {...back.address}
      data-testid="map-documents-back"
      data-return={back.to}
      className={controlClass({ shape: 'chip', size: 'lg', hoverSurface: 'lift', hoverInk: 'strong', className: 'flex-none' })}
    >
      <AtlasIcon name={backIcon} size={ICON_SIZE.md} />
      <span>{t(backLabel)}</span>
    </Link>
  );

  return (
    <div data-testid="map-documents" className="flex min-h-0 w-full flex-1 flex-col overflow-hidden">
      <div className="topology-ui-scale shrink-0">
        <PageHeaderBar
          frame="page"
          title={t('title')}
          titleAs="p"
          tabs={roomy ? undefined : views}
          actions={roomy ? <div className="flex items-center gap-4">{views}{wayBack}</div> : wayBack}
        />
      </div>
      <div key={view} data-testid="map-documents-panel" className={`flex min-h-0 min-w-0 flex-1 ${styles.panel}`}>
        {view === 'sets'
          ? <LibraryConstellations handle={handle} documents={vault.manifest?.docs ?? []} />
          : <DocsVaultPage initialCollection="ontology" documentScope="ontology" search={search} wayBackIsMap={back.to === 'map'} />}
      </div>
    </div>
  );
}
