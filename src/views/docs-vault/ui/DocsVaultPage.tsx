import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSectionHeading } from '@/shared/lib/vault-document/use-section-heading';
import { AnimatePresence } from 'framer-motion';
import { Link } from '@/shared/ui/routing/link';
import { useLocale, useTranslations } from 'use-intl';
import { isReadInWiki, noteDocumentMove, showDocument } from '@/entities/docs-vault';
import { projectsOfManifest, useDocumentDraftScope, useLocalVaultActions, useLocalVaultState } from '@/entities/vault-session';
import { useDocumentDetail } from '@/features/document-detail';
import { recentVaultRowKey, useForgetFolders } from '@/features/vault-switch';
import { plainHeadingText } from '@/shared/lib/vault-document/heading-anchor';
import { useVaultProblemCounts } from '@/features/vault-ontology';
import { useDocumentTitle } from '@/shared/lib/public-pages/use-document-title';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';
import { isOrganizationFolder } from '@/shared/lib/vault-folder/folder-contents';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { useClaimShellKey } from '@/shared/lib/keyboard/shell-key-claims';
import { usePageFolds } from '@/shared/lib/navigation/use-page-folds';
import { useHydrated } from '@/shared/lib/render-timing/use-hydrated';
import { usePanelPresence } from '@/shared/lib/render-timing/use-presence';
import { useTypingShortcuts } from '@/shared/lib/keyboard/use-typing-shortcut';
import {
  RouteLoadingFallback,
  SimilarNodeWarning,
  controlClass,
  useToast,
} from '@/shared/ui';
import { cn } from '@/shared/lib/cn';
import { areaClass } from '@/shared/ui/surfaces/area';
import type { LibrarySearch } from '@/shared/lib/navigation/screen-searches';
import { useBackToTop, useDocReadingScrollSpy } from '@/widgets/doc-reading-pane';
import { DocsVaultUnifiedPalette, StrandedDocumentRows, useFollowMovedDocument, useStrandedDocuments } from '@/widgets/docs-vault';
import { useDocAccess } from '../model/use-doc-access';
import { useDocCollection } from '../model/use-doc-collection';
import { useDocOutline } from '../model/use-doc-outline';
import { useDocReview } from '../model/use-doc-review';
import { useDocTabs } from '../model/use-doc-tabs';
import { useQuerySlugVerdict } from '../model/use-query-slug-verdict';
import { useDocWriteActions } from '../model/use-doc-write-actions';
import { useDocsVaultAddress } from '../model/use-docs-vault-url';
import { useDocsVaultCommands } from '../model/use-docs-vault-commands';
import { useDocsVaultFolder } from '../model/use-docs-vault-folder';
import { useVaultManifest } from '../model/use-vault-manifest';
import type { DocumentCollection } from '@/shared/lib/open-vault/validation-protocol';
import {
  readStoredListCollapsed,
  storeListCollapsed,
} from '../lib/persistence';
import { mapKindOf } from '../lib/document-place';
import { buildSkillParityHandoff } from '../lib/agent-files/skill-parity-handoff';
import type { SkillParityRow } from '../lib/agent-files/skill-parity';
import { useAdvancedMenu } from '../lib/use-advanced-menu';
import { vaultStatusBanner } from '../lib/vault-source/vault-status-banner';
import { useAgentFilesModel } from '../lib/agent-files/use-agent-files';
import { usePaletteState } from '../lib/use-palette-state';
import { useSkillParity } from '../lib/agent-files/use-skill-parity';
import { DocsVaultHeader } from './DocsVaultHeader';
import { DocsVaultDocumentPane } from './DocsVaultDocumentPane';
import { DocsVaultSidebar } from './DocsVaultSidebar';
import { DocsSidebarBody } from './sidebar/DocsSidebarBody';
import { DesktopVaultWelcome } from './welcome/DesktopVaultWelcome';
import { DocsVaultAuditModal } from './DocsVaultAuditModal';
import { DeleteDocDialog } from './doc-actions/DeleteDocDialog';
import { DocsVaultEmptyState } from './welcome/DocsVaultEmptyState';
import { EmptyDocuments } from './welcome/EmptyDocuments';
import { NewDocKindDialog } from './doc-actions/NewDocKindDialog';
import { RenameDocDialog } from './doc-actions/RenameDocDialog';

function DocsVaultContent({
  initialCollection,
  documentScope,
  search,
  wayBackIsMap,
}: {
  initialCollection: DocumentCollection;
  documentScope: 'all' | 'ontology';
  search: LibrarySearch;
  wayBackIsMap: boolean;
}) {
  const t = useTranslations('docsVault');
  const locale = useLocale();
  const siteT = useTranslations('metadata');
  const tSkillParity = useTranslations('skillParity');
  const toast = useToast();
  const localVault = useLocalVaultState('awaitingVaultChoice', 'errorCode', 'errorMessage', 'fileHandles', 'handle', 'recentVaults', 'status', 'storedVaultRecord');
  const localVaultActions = useLocalVaultActions();
  const openLocalVault = localVaultActions.open;
  const forgetFolders = useForgetFolders(localVaultActions.forgetRecent);
  const address = useDocsVaultAddress(search);
  const {
    getDocAddress,
    getProjectAddress,
    treeSort,
    treeGroup,
    handleTreeSortChange,
    handleTreeGroupChange,
  } = address;
  const vault = useVaultManifest({
    querySlug: address.querySlug,
    documentScope,
    initialCollection,
  });
  const { selectedSlug } = vault;
  const { paletteQuery, setPaletteQuery, paletteOpen } = usePaletteState();
  const { setOpen: setAdvancedOpen } = useAdvancedMenu();
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [sourceTreeOpen, setSourceTreeOpen] = useState(false);
  const [isListPutAway, setListPutAway] = useState(readStoredListCollapsed);
  // A narrow page starts with its list closed and forgets a press there, so the wide page's own choice stands.
  const folds = usePageFolds();
  const [isListOpenedInFold, setListOpenedInFold] = useState(false);
  if (!folds && isListOpenedInFold) setListOpenedInFold(false);
  const docListCollapsed = folds ? !isListOpenedInFold : isListPutAway;
  const [docListToggled, setDocListToggled] = useState(false);
  const [treeToolsHost, setTreeToolsHost] = useState<HTMLDivElement | null>(null);
  const docListPresence = usePanelPresence(!docListCollapsed);
  const docListLeaving = docListToggled && docListCollapsed && docListPresence.mounted;
  const src = useDocsVaultFolder({ address, vault });
  const listCollapsedStored = src.stored;
  const toggleDocListCollapsed = useCallback(() => {
    setDocListToggled(true);
    if (folds) {
      setListOpenedInFold((opened) => !opened);
      return;
    }
    setListPutAway((collapsed) => {
      const next = !collapsed;
      if (listCollapsedStored) storeListCollapsed(next);
      return next;
    });
  }, [folds, listCollapsedStored]);
  const {
    handleTogglePin,
    showDesktopWelcome,
    folderSettled,
    handleOpenDogfoodVault,
    showDogfoodHint,
    isLocalSourceLoaded,
  } = src;

  const [contractOpen, setContractOpen] = useState(false);
  const problemCounts = useVaultProblemCounts(contractOpen);
  const closePopovers = useCallback(() => {
    setAdvancedOpen(false);
    setPaletteQuery(null);
  }, [setAdvancedOpen, setPaletteQuery]);
  const openContract = useCallback(() => {
    closePopovers();
    setContractOpen(true);
  }, [closePopovers]);
  const closeContract = useCallback(() => setContractOpen(false), []);
  const { articleScrollRef, activeHeadingSlug, setActiveHeadingSlug } =
    useDocReadingScrollSpy(selectedSlug, src.recentKey);
  const backToTop = useBackToTop(articleScrollRef, selectedSlug);
  const {
    manifest,
    legacyDocumentMode,
    scopedDocs,
    selectedDoc,
    selectedIsGone,
    mapCensus,
    docsBySlug,
    vaultSlugs,
    refSlugResolver,
  } = vault;
  const draftScope = useDocumentDraftScope();
  // A new document here is a concept, which an organization folder does not hold.
  const createsDocuments = !legacyDocumentMode && !isOrganizationFolder(manifest);
  const access = useDocAccess({ isLocalSourceLoaded, selectedSlug, selectedIsGone, vaultScope: draftScope });
  const stranded = useStrandedDocuments(draftScope, isLocalSourceLoaded ? manifest.docs : null);
  const { getDocContent, resolveImage, canEditCurrent, editResolver, editing, setEditing, openAtLine } = access;
  const shownSlug = selectedDoc?.slug ?? null;
  useEffect(() => (shownSlug === null ? undefined : showDocument(shownSlug)), [shownSlug]);
  const selectedDetail = useDocumentDetail(selectedDoc);
  const tabs = useDocTabs({ address, vault, src });
  const { openDocTabs } = tabs;
  const { missingQuerySlug, vaultScope, appTouchedSlugsRef } = useQuerySlugVerdict({
    address,
    vault,
    src,
  });
  const selectedDocDisplayTitle = selectedDoc
    ? resolveLocaleDisplayName(selectedDoc.frontmatter, locale, selectedDoc.title)
    : "";
  const writes = useDocWriteActions({
    address,
    vault,
    src,
    appTouchedSlugsRef,
    access,
    setAdvancedOpen,
    closePopovers,
  });
  const {
    deleteTarget,
    setDeleteTarget,
    handleDeleteCurrent,
    confirmDelete,
    renameTarget,
    setRenameTarget,
    handleRenameCurrent,
    confirmRename,
    isSlugTaken,
    handleScaffoldOntologyStarter,
    newDocKindDialogOpen,
    setNewDocKindDialogOpen,
    handleOpenNewDocDialog,
    pendingSimilarDoc,
    handleCreateNewDocWithKind,
    openPendingSimilarDoc,
    createPendingDocAnyway,
    domainOptions,
    openDomain,
    kindChangeReferrers,
    handlePatchDocFrontmatter,
    handleMoveToKindFolder,
    handleGiveUid,
  } = writes;
  useFollowMovedDocument({
    vaultScope: draftScope,
    shown: shownSlug,
    movedTo: vault.selectedMovedTo,
    isAppMoving: writes.isMoving,
    follow: (from, to) => {
      if (selectedDoc?.slug === from) noteDocumentMove(draftScope, selectedDoc, to);
      src.replaceInLists(from, to);
      // A section named in the address would open the page to read, and the words are being written.
      address.writeAddress({ slug: to }, editing ? { hash: '' } : undefined);
    },
    onCannotFollow: vault.stayBehind,
  });
  // Static export cannot prebuild per-slug metadata; mirrors layout.tsx's `%s · siteName`.
  useDocumentTitle(
    selectedDoc ? `${selectedDocDisplayTitle} · ${siteT('siteName')}` : null,
  );
  const { toReview, selectedReviewRow, reviewBusy, handleReviewWrite } = useDocReview({
    scopedDocs,
    selectedSlug,
    selectedDoc,
  });
  const {
    docCollection,
    highlightQuery,
    collectionDocs,
    collectionTagCounts,
    collectionManifest,
    collectionDocSlugs,
    collectionCounts,
    collectionPinnedSlugs,
    collectionRecentSlugs,
    handleCollectionChange,
    handleSelect,
    handleCloseDocTab,
  } = useDocCollection({
    address,
    vault,
    src,
    tabs,
    appTouchedSlugsRef,
    documentScope,
    initialCollection,
    setActiveTag,
  });
  const handleSelectFromSidebar = useCallback(
    (slug: string) => {
      handleSelect(slug);
      setSourceTreeOpen(false);
    },
    [handleSelect],
  );
  useClaimShellKey('search');
  useTypingShortcuts([
    {
      combo: { key: 'k', meta: true },
      // While a document is edited the key inserts a link.
      inFields: !editing,
      onFire: () => setPaletteQuery((q) => (q === null ? '' : null)),
    },
    {
      combo: { key: 'p', meta: true, withoutShift: true },
      onFire: () => setPaletteQuery((q) => (q === null ? '' : null)),
    },
    {
      combo: { key: 'o', meta: true },
      onFire: () => setPaletteQuery((q) => (q === null ? '' : null)),
    },
    {
      combo: { key: 'p', meta: true, shift: true },
      onFire: () => setPaletteQuery((q) => (q === null ? '> ' : null)),
    },
    {
      combo: { key: '/' },
      disabled: paletteOpen,
      onFire: () => setPaletteQuery(''),
    },
  ]);
  const [paintedBody, setPaintedBody] = useState<{ doc: string; title: string | null; text: string } | null>(null);
  const sectionHeading = useSectionHeading(paintedBody?.text ?? null);
  const { outlineHeadings, showOutlineRail, handleHeadingNavigate } = useDocOutline({
    docHeadings: selectedDetail?.headings,
    setActiveHeadingSlug,
    paintedDoc: paintedBody?.doc ?? null,
    sectionHeading,
  });
  const { commands } = useDocsVaultCommands({
    src,
    access,
    address,
    writes,
    selectedSlug,
    activeTag,
    setActiveTag,
    createsDocuments,
  });
  const agentFiles = useAgentFilesModel(manifest, localVault.fileHandles);
  const skillParityRoot =
    localVault.handle ? getTauriVaultRootPath(localVault.handle) ?? null : null;
  const skillParity = useSkillParity(skillParityRoot);
  const handleCopySkillParityHandoff = useCallback(
    (rows: SkillParityRow[]) => {
      if (!skillParityRoot) return;
      const text = buildSkillParityHandoff(rows, skillParityRoot);
      if (!text) return;
      void navigator.clipboard
        .writeText(text)
        .then(() => toast.show(tSkillParity("copied"), "success"))
        .catch(() => toast.show(tSkillParity("copyFailed"), "error"));
    },
    [toast, tSkillParity, skillParityRoot],
  );
  const handleOpenFolder = useCallback(() => {
    void openLocalVault();
  }, [openLocalVault]);

  const reportPaintedBody = useCallback((doc: string, body: { title: string | null; text: string } | null) => {
    const title = body?.title ?? null;
    const text = body?.text ?? '';
    setPaintedBody((previous) => (previous?.doc === doc && previous.title === title && previous.text === text ? previous : { doc, title, text }));
  }, []);
  // The text's own first heading names the page, from the outline until the body is painted; no name is drawn before either is known.
  const outlinedTitle = selectedDetail?.headings.find((heading) => heading.depth === 1);
  const bodyTitle = paintedBody?.doc === shownSlug ? paintedBody.title : selectedDetail ? (outlinedTitle ? plainHeadingText(outlinedTitle.text) : null) : undefined;
  const pageTitle = bodyTitle === undefined ? '\u00a0' : bodyTitle ?? selectedDocDisplayTitle;
  // With nothing to list, find or order, only the way to a first document is drawn.
  const emptyFolder = localVault.status === 'loaded' && selectedDoc === null && scopedDocs.length === 0 && stranded.length === 0;
  const headerTreeTools =
    documentScope === 'ontology' && !legacyDocumentMode && !docListCollapsed && !showDesktopWelcome;

  const tabKindOf = (slug: string) => {
    const doc = docsBySlug.get(slug);
    return doc ? mapKindOf(doc, projectsOfManifest(manifest)) : null;
  };

  // One neutral frame until the remembered folder and its lists settle, so the empty state never paints as its data.
  if (!folderSettled) return <RouteLoadingFallback />;

  const folderBanner = vaultStatusBanner(localVault);
  // What went wrong stands in the page it is about; with no page, over the folder chooser.
  const notices = (
    <>
      {(localVault.status === 'error' ||
        localVault.status === 'permission-needed') &&
      /* The chooser marks a vanished folder itself, so the banner would say it twice. */
      !(showDesktopWelcome && localVault.errorCode === 'path-missing') ? (
        <div
          className="mx-3 mt-3 flex flex-none items-center gap-2 rounded-card bg-[color:var(--color-danger-a08)] px-4 py-2 text-body text-[color:var(--color-danger-text-strong)]"
          role="status"
        >
          <span className="flex-1">
            {t(folderBanner.key, folderBanner.values)}
          </span>
          <button
            type="button"
            onClick={() =>
              localVault.status === 'permission-needed'
                ? localVaultActions.requestPermission()
                : void openLocalVault()
            }
            className={controlClass({
              shape: 'chip',
              tone: 'danger',
              className: 'hover:bg-[color:var(--color-danger-a12)]',
            })}
          >
            {t('vaultStatus.openPicker')}
          </button>
        </div>
      ) : null}
      {missingQuerySlug ? (
        <div
          className="mx-3 mt-3 flex flex-none items-center gap-2 rounded-card bg-[color:var(--color-amber-source-a08)] px-4 py-2 text-body text-[color:var(--color-status-warning)]"
          role="status"
          data-testid="docs-missing-slug-banner"
        >
          <span className="min-w-0 flex-1 truncate">
            {t('vaultStatus.missingSlugBanner', { slug: missingQuerySlug })}
          </span>
          {selectedDoc ? (
            <Link
              {...getDocAddress(selectedDoc.slug)}
              data-testid="docs-missing-slug-fallback"
              className={controlClass({ shape: 'link', tone: 'secondary', className: 'shrink-0 text-label' })}
            >
              {t('vaultStatus.openFallback')}
            </Link>
          ) : null}
        </div>
      ) : null}
    </>
  );
  return (
    <div className="flex h-full w-full">
      <div className="topology-ui-scale relative flex h-full min-w-0 flex-1 flex-col bg-[color:var(--color-canvas)] text-[color:var(--color-text-primary)]">
      {/* 44px chrome grid keeps the content start line fixed across views. Below lg the header
         wraps to two rows to avoid overflow at 390px (local-vault-picker.spec.ts). */}
      <div data-chrome-grid="44" className="flex-none">
      <DocsVaultHeader
        legacyDocumentMode={legacyDocumentMode}
        docListCollapsed={docListCollapsed}
        conceptDocumentsAddress={address.conceptDocumentsAddress}
        setSourceTreeOpen={setSourceTreeOpen}
        toggleDocListCollapsed={toggleDocListCollapsed}
        setAdvancedOpen={setAdvancedOpen}
        openContract={openContract}
        openDocTabs={openDocTabs}
        tabKindOf={tabKindOf}
        selectedSlug={selectedSlug}
        handleSelect={handleSelect}
        handleCloseDocTab={handleCloseDocTab}
        setPaletteQuery={setPaletteQuery}
        treeToolsHostRef={headerTreeTools ? setTreeToolsHost : undefined}
        showPageHeading={selectedDoc === null || editing || showDesktopWelcome}
        onlyCreate={emptyFolder ? (canEditCurrent ? handleOpenNewDocDialog : handleOpenFolder) : null}
      />
      </div>
      <DocsVaultAuditModal
        skillParity={skillParity}
        onCopySkillParityHandoff={handleCopySkillParityHandoff}
        tSkillParity={tSkillParity}
        open={contractOpen}
        manifest={manifest}
        conceptCount={mapCensus.concepts}
        relationCount={mapCensus.relations}
        offMapCount={mapCensus.offMap}
        problems={problemCounts}
        documentAddress={getDocAddress}
        onClose={closeContract}
        t={t}
      />

      {showDesktopWelcome ? notices : null}

      {showDesktopWelcome ? (
        <DesktopVaultWelcome
          status={localVault.status}
          recentVaults={localVault.recentVaults}
          onOpen={() => void openLocalVault()}
          onOpenDogfoodPath={handleOpenDogfoodVault}
          onOpenRecent={(record) => void localVaultActions.openRecent(record)}
          onForgetRecent={(record) => void forgetFolders(record)}
          tellRemovals={localVaultActions.tellRemovals}
          currentVaultKey={
            localVault.storedVaultRecord
              ? recentVaultRowKey(localVault.storedVaultRecord)
              : null
          }
          choosing={localVault.awaitingVaultChoice}
          showDogfoodHint={showDogfoodHint}
          t={t}
        />
      ) : (
        <>
          <div className="relative flex min-h-0 flex-1">
        {emptyFolder ? null : <DocsVaultSidebar
          sourceTreeOpen={sourceTreeOpen}
          setSourceTreeOpen={setSourceTreeOpen}
          docListCollapsed={docListCollapsed}
          docListLeaving={docListLeaving}
          docListToggled={docListToggled}
          isOpenedInFold={isListOpenedInFold}
        >
          {(placement) => (
            <DocsSidebarBody
              toReview={toReview}
              above={<StrandedDocumentRows documents={stranded.filter(({ slug }) => !isReadInWiki(slug))} selectedSlug={selectedSlug} addressOf={getDocAddress} />}
              pinnedSlugs={collectionPinnedSlugs}
              recentSlugs={collectionRecentSlugs}
              selectedSlug={selectedSlug}
              docsBySlug={docsBySlug}
              activeTag={activeTag}
              manifest={collectionManifest}
              collection={docCollection}
              collectionCounts={collectionCounts}
              showCollectionChooser={documentScope !== 'ontology'}
              showCreateDocument={createsDocuments}
              visibleDocSlugs={collectionDocSlugs}
              onSelect={handleSelectFromSidebar}
              onCollectionChange={handleCollectionChange}
              onTogglePin={handleTogglePin}
              onTagSelect={setActiveTag}
              onCreateNewDoc={canEditCurrent ? handleOpenNewDocDialog : handleOpenFolder}
              canCreateNewDoc={canEditCurrent}
              sort={treeSort}
              group={treeGroup}
              onSortChange={handleTreeSortChange}
              onGroupChange={handleTreeGroupChange}
              agentFiles={documentScope === 'ontology' ? null : agentFiles}
              toolsHost={placement === 'pane' && headerTreeTools ? treeToolsHost : null}
            />
          )}
        </DocsVaultSidebar>}

        <main
          id="main"
          tabIndex={-1}
          className={cn('flex min-w-0 flex-1 flex-col overflow-hidden', !emptyFolder && areaClass({ top: 'bar', left: docListCollapsed ? 'sheet' : 'pane', right: 'sheet' }))}
          /**
           * Measures in the installed app whether dot directories were read, a desktop capability a browser
           * cannot prove (`.claude/rules/surfaces.md`). `-` means no capability
           * (web), `0/0` means capable with no skill tree.
           */
          data-skill-parity={
            skillParity ? `${skillParity.rows.length}/${skillParity.disagreeing}` : "-"
          }
        >
          {notices}
          {selectedDoc ? (
            <DocsVaultDocumentPane
              selectedDoc={selectedDoc}
              title={pageTitle}
              titleAnchor={outlinedTitle?.slug}
              wayBackIsMap={wayBackIsMap}
              onBodyPainted={reportPaintedBody}
              editing={editing}
              openAtLine={openAtLine}
              setEditing={setEditing}
              canEditCurrent={canEditCurrent}
              handleRenameCurrent={handleRenameCurrent}
              handleDeleteCurrent={handleDeleteCurrent}
              articleScrollRef={articleScrollRef}
              showOutlineRail={showOutlineRail}
              outlineHeadings={outlineHeadings}
              activeHeadingSlug={activeHeadingSlug}
              handleHeadingNavigate={handleHeadingNavigate}
              backToTop={backToTop}
              editResolver={editResolver}
              vaultScope={vaultScope}
              draftScope={draftScope}
              isGone={selectedIsGone}
              manifest={manifest}
              domainOptions={domainOptions}
              handlePatchDocFrontmatter={handlePatchDocFrontmatter}
              handleMoveToKindFolder={handleMoveToKindFolder}
              handleGiveUid={handleGiveUid}
              kindChangeReferrers={kindChangeReferrers}
              handleSelect={handleSelect}
              refSlugResolver={refSlugResolver}
              docsBySlug={docsBySlug}
              selectedReviewRow={selectedReviewRow}
              getDocContent={getDocContent}
              reviewBusy={reviewBusy}
              handleReviewWrite={handleReviewWrite}
              vaultSlugs={vaultSlugs}
              getDocAddress={getDocAddress}
              getProjectAddress={getProjectAddress}
              highlightQuery={highlightQuery}
              resolveImage={resolveImage}
            />
          ) : emptyFolder ? (
            <EmptyDocuments write={canEditCurrent ? { onCreate: handleOpenNewDocDialog, onStarter: handleScaffoldOntologyStarter } : null} />
          ) : (
            <DocsVaultEmptyState
              docCount={scopedDocs.length}
              onOpenTree={() => setSourceTreeOpen(true)}
            />
          )}
        </main>

          </div>
        </>
      )}

      <AnimatePresence>
        {paletteOpen ? (
          <DocsVaultUnifiedPalette
            key="docs-unified-palette"
            onClose={() => setPaletteQuery(null)}
            docs={collectionDocs}
            recentSlugs={collectionRecentSlugs}
            pinnedSlugs={collectionPinnedSlugs}
            commands={commands}
            tagCounts={collectionTagCounts}
            onDocSelect={(slug, q) => handleSelect(slug, q)}
            onTagSelect={(tag) => setActiveTag(tag)}
            initialQuery={paletteQuery ?? ''}
            getDocAddress={getDocAddress}
            searchesFileText={getDocContent !== undefined}
          />
        ) : null}
      </AnimatePresence>

      <NewDocKindDialog
        open={newDocKindDialogOpen}
        domains={domainOptions}
        openDomain={openDomain}
        onSelect={handleCreateNewDocWithKind}
        onClose={() => setNewDocKindDialogOpen(false)}
      />
      <RenameDocDialog
        target={renameTarget}
        isTaken={isSlugTaken}
        onCancel={() => setRenameTarget(null)}
        onConfirm={confirmRename}
      />
      <DeleteDocDialog
        target={deleteTarget}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
      />

      <AnimatePresence>
        {pendingSimilarDoc ? (
          <div
            key="pending-similar-doc"
            className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--app-status-bar-height,0px)+1.5rem)] z-30 flex justify-center px-4"
          >
            <div className="pointer-events-auto w-full max-w-[var(--dialog-w-sm)]">
              <SimilarNodeWarning
                message={t('dialog.similarNodeWarning', { title: pendingSimilarDoc.match.title })}
                openLabel={t('dialog.similarNodeOpen')}
                createAnywayLabel={t('dialog.similarNodeCreateAnyway')}
                onOpen={openPendingSimilarDoc}
                onCreateAnyway={createPendingDocAnyway}
              />
            </div>
          </div>
        ) : null}
      </AnimatePresence>
      </div>
    </div>
  );
}

export function DocsVaultPage({
  initialCollection = 'guides',
  documentScope = 'all',
  search,
  wayBackIsMap = false,
}: {
  initialCollection?: DocumentCollection;
  documentScope?: 'all' | 'ontology';
  search: LibrarySearch;
  /** The page's own way back leads to the map, so a document offers no second one. */
  wayBackIsMap?: boolean;
}) {
  // Local-first core (`.claude/rules/local-first.md` §1): no auth gate before the vault picker.
  // The exported HTML holds only the neutral frame: the remembered folder is known after hydration.
  const hydrated = useHydrated();
  if (!hydrated) return <RouteLoadingFallback />;
  return (
    // Prerendered HTML carries this fallback; null would start as a black screen.
    <Suspense fallback={<RouteLoadingFallback />}>
      <DocsVaultContent
        initialCollection={initialCollection}
        documentScope={documentScope}
        search={search}
        wayBackIsMap={wayBackIsMap}
      />
    </Suspense>
  );
}
