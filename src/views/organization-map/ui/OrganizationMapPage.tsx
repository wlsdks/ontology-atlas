import { notFound, useNavigate } from '@tanstack/react-router';
import { useCallback, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslations } from 'use-intl';

import { useDataSourceMode, useLocalVaultState } from '@/entities/vault-session';
import { relationLabel as labelOfRelation, type RelationWords } from '@/shared/lib/organization/relation-label';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { isOrganizationFolder } from '@/shared/lib/vault-folder/vault-shape';
import { Button, FeatureStage, WaitStage } from '@/shared/ui';
import { OrganizationMap, type MapPosition, type OrganizationMapControls, type OrganizationMapDocumentType } from '@/widgets/organization-map';

import { shownSelection, type MapSelection } from '../model/map-selection';
import { holdPositions, useOrganizationMapRead } from '../model/use-organization-map-read';
import { connectionsOf, DocumentPanel } from './DocumentPanel';
import { MapZoomControls } from './MapZoomControls';
import { MapKey } from './MapKey';
import { TypeGlyphSvg } from './TypeGlyphSvg';

type MapState = 'loading' | 'failed' | 'empty' | 'ready';

/** The panel's width (24rem) and its inset (1rem), which a selection pans clear of. */
const PANEL_INSET_PX = 24 * 16 + 16;
/** The gap (1rem) between the map's edge, or the panel, and the zoom tiles. */
const EDGE_INSET_PX = 16;

/**
 * `/organization-map`: an organization folder's documents as a graph to touch. The canvas fills the
 * pane; a press opens the compact panel at its right inset; Escape lets go. Another folder's
 * address answers as an unknown one does.
 */
export function OrganizationMapPage() {
  const t = useTranslations('organization');
  const mode = useDataSourceMode();
  const vault = useLocalVaultState('handle', 'status', 'manifest');
  const vaultLoading = mode === 'local' && (vault.status === 'opening' || vault.status === 'loading');
  const organizationFolder = isOrganizationFolder(vault.manifest?.docs ?? []);
  const rootPath = vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null;
  const navigate = useNavigate({ from: '/$locale' });
  const read = useOrganizationMapRead(organizationFolder && !vaultLoading ? rootPath : null, vault.manifest);
  const [selected, setSelected] = useState<MapSelection | null>(null);
  const documents = read.value?.map.documents;
  const state: MapState = read.failed ? 'failed' : !read.value ? 'loading' : read.value.map.documents.length === 0 ? 'empty' : 'ready';
  const select = useCallback(
    (slug: string | null, via?: 'keyboard') => setSelected(slug ? { rootPath, slug, focusPanel: via === 'keyboard' } : null),
    [rootPath],
  );
  const walkTo = useCallback((slug: string) => select(slug, 'keyboard'), [select]);
  const onMoved = useCallback((positions: MapPosition[]) => {
    if (rootPath) holdPositions(rootPath, positions);
  }, [rootPath]);
  const relationWords = t.raw('relations') as RelationWords;
  const relationLabel = useCallback((says: string) => labelOfRelation(says, relationWords), [relationWords]);
  const typeLabel = useCallback((type: OrganizationMapDocumentType) => t(`types.${type}`), [t]);
  const mapDocuments = useMemo(() => new Map((documents ?? []).map((document) => [document.slug, document])), [documents]);
  const shown = shownSelection(selected, rootPath, mapDocuments);
  const selectedSlug = shown?.slug ?? null;
  // A re-read that removed or renamed the selected document lets the selection go with it.
  if (selected && !shown && read.value && selected.rootPath === rootPath) setSelected(null);
  const selectedDocument = selectedSlug ? mapDocuments.get(selectedSlug) ?? null : null;
  const detail = selectedSlug && read.value ? read.value.details.get(selectedSlug) ?? null : null;
  const connections = useMemo(
    () => (selectedSlug && read.value ? connectionsOf(selectedSlug, read.value.map.links, mapDocuments) : []),
    [mapDocuments, read.value, selectedSlug],
  );
  const controls = useRef<OrganizationMapControls | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  // Closing while the focus is in the panel hands it back to the document's button in the map's
  // list (or the canvas), before the panel and its focused control leave.
  const closePanel = useCallback(() => {
    if (selectedSlug && panelRef.current?.contains(window.document.activeElement)) controls.current?.focusDocument(selectedSlug);
    select(null);
  }, [select, selectedSlug]);

  // Another folder's address answers as an unknown one does; thrown after every hook has run.
  if (mode === 'local' && vault.status === 'loaded' && !organizationFolder) throw notFound();

  const letGoOnEscape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || selectedSlug === null) return;
    event.stopPropagation();
    closePanel();
  };

  return (
    <main
      id="main"
      tabIndex={-1}
      data-testid="organization-map-page"
      data-organization-map-state={state}
      onKeyDown={letGoOnEscape}
      className="relative flex min-h-0 flex-1 overflow-hidden bg-[color:var(--color-canvas)] text-[color:var(--color-text-primary)]"
    >
      <h1 className="sr-only">{t('map.label', { count: documents?.length ?? 0 })}</h1>
      {state === 'ready' && read.value ? (
        <>
          <OrganizationMap
            documents={read.value.map.documents}
            links={read.value.map.links}
            selectedSlug={selectedSlug}
            onSelect={select}
            onMoved={onMoved}
            relationLabel={relationLabel}
            typeLabel={typeLabel}
            label={t('map.label', { count: read.value.map.documents.length })}
            rightInsetPx={selectedDocument ? PANEL_INSET_PX : 0}
            controlsRef={controls}
          />
          <MapKey />
          <MapZoomControls controls={controls} rightPx={(selectedDocument ? PANEL_INSET_PX : 0) + EDGE_INSET_PX} />
          {selectedDocument ? (
            <DocumentPanel
              key={selectedDocument.slug}
              mapDocument={selectedDocument}
              document={detail}
              connections={connections}
              relationLabel={relationLabel}
              panelRef={panelRef}
              takeFocus={shown?.focusPanel === true}
              onSelect={walkTo}
              onClose={closePanel}
            />
          ) : null}
        </>
      ) : state === 'loading' ? (
        <WaitStage mark="orbit" delayed title={t('map.loading')} data-testid="organization-map-loading" />
      ) : state === 'failed' ? (
        <WaitStage
          title={t('readFailed')}
          data-testid="organization-map-failed"
          action={(
            <Button type="button" variant="outline" className="mt-5" onClick={read.retry} data-testid="organization-map-read-again">
              {t('readAgain')}
            </Button>
          )}
        />
      ) : (
        <div className="flex flex-1 items-center justify-center">
          <FeatureStage
            data-testid="organization-map-empty"
            art={() => <SevenTypes />}
            title={t('map.emptyTitle')}
            body={t('map.emptyBody')}
            action={(
              <Button type="button" size="sm" className="atlas-touch-floor" data-testid="organization-map-go-to-organization" onClick={() => void navigate({ to: '/$locale/organization/' })}>
                {t('map.goToOrganization')}
              </Button>
            )}
          />
        </div>
      )}
    </main>
  );
}

const SEVEN_TYPES: readonly OrganizationMapDocumentType[] = ['unit', 'role', 'system', 'work', 'decision', 'commitment', 'goal'];

/** The empty stage's art: the seven signs the map will draw, faint, on a ring of quiet lines. */
function SevenTypes() {
  const size = 132;
  const ring = 50;
  const points = SEVEN_TYPES.map((type, index) => {
    const angle = (index / SEVEN_TYPES.length) * Math.PI * 2 - Math.PI / 2;
    return { type, x: size / 2 + Math.cos(angle) * ring, y: size / 2 + Math.sin(angle) * ring };
  });
  return (
    <div aria-hidden className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="absolute inset-0 text-[color:var(--organization-map-link)]">
        {points.map((point, index) => {
          const next = points[(index + 2) % points.length];
          return <line key={point.type} x1={point.x} y1={point.y} x2={next.x} y2={next.y} stroke="currentColor" strokeWidth="1" strokeDasharray={index % 3 === 0 ? undefined : index % 3 === 1 ? '5 4' : '0.01 4'} strokeLinecap="round" />;
        })}
      </svg>
      {points.map((point) => (
        <span
          key={point.type}
          className="absolute flex size-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[color:var(--organization-map-node-ring)] bg-[color:var(--organization-map-node-fill)] text-[color:var(--organization-map-glyph)]"
          style={{ left: point.x, top: point.y }}
        >
          <TypeGlyphSvg type={point.type} size={14} />
        </span>
      ))}
    </div>
  );
}
