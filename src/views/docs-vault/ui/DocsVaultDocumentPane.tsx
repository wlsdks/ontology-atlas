import type { useDocReview } from '../model/use-doc-review';
import type { useDocAccess } from '../model/use-doc-access';
import type { useDocWriteActions } from '../model/use-doc-write-actions';
import type { useVaultManifest } from '../model/use-vault-manifest';
import type { useDocOutline } from '../model/use-doc-outline';
import type { useDocsVaultAddress } from '../model/use-docs-vault-url';
import { useCallback, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { TextCursorInput, Trash2 } from 'lucide-react';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { projectsOfManifest, useLocalVaultActions, useLocalVaultState } from '@/entities/vault-session';
import { useDocumentProblems } from '@/features/vault-ontology';
import { Button, IconButton } from '@/shared/ui';
import { wroteInApp } from '@/shared/lib/edit-provenance/app-write-windows';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { isOrganizationFolder } from '@/shared/lib/vault-folder/folder-contents';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { DocReadingPane, useBackToTop, useDocReadingScrollSpy } from '@/widgets/doc-reading-pane';
import { DocsVaultEditor, DocsVaultViewer, DocumentActions, useWaitingDraft } from '@/widgets/docs-vault';
import type { VaultManifest } from '@/entities/docs-vault';
import { documentPlace } from '../lib/document-place';
import { isNotText, useDocumentBand } from '../model/use-document-band';
import { useEditorNote } from '../model/use-editor-note';
import { DocFrontmatterBlock, propertyCountOf } from './DocFrontmatterBlock';
import { DocumentEnd } from './document-head/DocumentEnd';
import { DocumentTop, offMapReason } from './document-head/DocumentTop';
import { PageBand } from './document-head/PageBand';

export function DocsVaultDocumentPane({
  selectedDoc,
  title,
  titleAnchor,
  wayBackIsMap,
  onBodyPainted,
  editing,
  setEditing,
  openAtLine,
  canEditCurrent,
  handleRenameCurrent,
  handleDeleteCurrent,
  articleScrollRef,
  showOutlineRail,
  outlineHeadings,
  activeHeadingSlug,
  handleHeadingNavigate,
  backToTop,
  editResolver,
  vaultScope,
  draftScope,
  isGone,
  manifest,
  domainOptions,
  handlePatchDocFrontmatter,
  handleMoveToKindFolder,
  handleGiveUid,
  kindChangeReferrers,
  handleSelect,
  refSlugResolver,
  docsBySlug,
  selectedReviewRow,
  getDocContent,
  reviewBusy,
  handleReviewWrite,
  vaultSlugs,
  getDocAddress,
  getProjectAddress,
  highlightQuery,
  resolveImage,
}: {
  selectedDoc: VaultManifest['docs'][number];
  title: string;
  titleAnchor: string | undefined;
  wayBackIsMap: boolean;
  onBodyPainted: (doc: string, body: { title: string | null; text: string } | null) => void;
  editing: boolean;
  setEditing: (editing: boolean, line?: number | null) => void;
  /** The line of the file the editor opens on, when a fault sent the person there. */
  openAtLine: ReturnType<typeof useDocAccess>['openAtLine'];
  canEditCurrent: boolean;
  handleRenameCurrent: () => void;
  handleDeleteCurrent: () => void;
  articleScrollRef: ReturnType<typeof useDocReadingScrollSpy>['articleScrollRef'];
  showOutlineRail: boolean;
  outlineHeadings: ReturnType<typeof useDocOutline>['outlineHeadings'];
  activeHeadingSlug: string | null;
  handleHeadingNavigate: (slug: string) => void;
  backToTop: ReturnType<typeof useBackToTop>;
  editResolver: ReturnType<typeof useDocAccess>['editResolver'];
  vaultScope: string;
  /** The folder this document's unsaved words are kept for. */
  draftScope: string;
  /** Its file left the folder while the editor held words. */
  isGone: boolean;
  manifest: VaultManifest;
  domainOptions: ReturnType<typeof useDocWriteActions>['domainOptions'];
  handlePatchDocFrontmatter: ReturnType<typeof useDocWriteActions>['handlePatchDocFrontmatter'];
  handleMoveToKindFolder: ReturnType<typeof useDocWriteActions>['handleMoveToKindFolder'];
  handleGiveUid: ReturnType<typeof useDocWriteActions>['handleGiveUid'];
  kindChangeReferrers: ReturnType<typeof useDocWriteActions>['kindChangeReferrers'];
  handleSelect: (slug: string, query?: string) => void;
  refSlugResolver: ReturnType<typeof useVaultManifest>['refSlugResolver'];
  docsBySlug: ReturnType<typeof useVaultManifest>['docsBySlug'];
  selectedReviewRow: ReturnType<typeof useDocReview>['selectedReviewRow'];
  getDocContent: ReturnType<typeof useDocAccess>['getDocContent'];
  reviewBusy: boolean;
  handleReviewWrite: ReturnType<typeof useDocReview>['handleReviewWrite'];
  vaultSlugs: ReturnType<typeof useVaultManifest>['vaultSlugs'];
  getDocAddress: ReturnType<typeof useDocsVaultAddress>['getDocAddress'];
  getProjectAddress: ReturnType<typeof useDocsVaultAddress>['getProjectAddress'];
  highlightQuery: string | undefined;
  resolveImage: ReturnType<typeof useDocAccess>['resolveImage'];
}) {
  const t = useTranslations('docsVault');
  const tExample = useTranslations('firstRun.example');
  const localVault = useLocalVaultState('agentActivityStatus', 'example', 'handle', 'selfEditTimestamps');
  const rootPath = localVault.handle ? getTauriVaultRootPath(localVault.handle) ?? null : null;
  const { createDoc, open: openFolder, saveDoc } = useLocalVaultActions();
  // A document renamed outside keeps its identity; these words are then a document of their own.
  const saveAsNew = useCallback((slug: string, content: string) => createDoc(slug, content, { asOwnNote: true }), [createDoc]);
  const projects = projectsOfManifest(manifest);
  const intent = useFocusIntent();
  // A link to a section and a search match each bring the reader to their own line.
  const landsElsewhere = useCallback(() => Boolean(highlightQuery) || window.location.hash !== '', [highlightQuery]);
  const readingScroll = useKeptScroll(`${vaultScope}:docs:${selectedDoc.slug}`, articleScrollRef, landsElsewhere);
  /** The document whose properties are open, and whether they were asked for to give it a kind. */
  const [properties, setProperties] = useState<{ slug: string; choosesKind: boolean } | null>(null);
  const propertiesOpen = properties?.slug === selectedDoc.slug;
  const locale = useLocale();
  const problems = useDocumentProblems(selectedDoc.slug, null);
  const linkedFrom = useMemo(
    () => (manifest.backlinkSources?.[selectedDoc.slug] ?? []).flatMap((slug) => docsBySlug.get(slug) ?? []),
    [docsBySlug, manifest.backlinkSources, selectedDoc.slug],
  );
  const place = documentPlace(selectedDoc, { projects, docsBySlug, refSlugResolver, locale });
  const band = useDocumentBand({ doc: selectedDoc, problems, reviewRow: selectedReviewRow, getDocContent });
  const editorNote = useEditorNote(problems, band);
  const draftText = useWaitingDraft(draftScope, selectedDoc.slug, !editing);
  // The example takes no write, so no draft of it can wait.
  const unsavedText = canEditCurrent ? draftText : null;
  const saveFirst = unsavedText === null ? null : () => setEditing(true);
  const offMap = offMapReason(selectedDoc, projects);
  // One kind outside the organization's own places would turn the whole folder into a code map.
  const isUnreadable = isNotText(problems);
  const takesKind = canEditCurrent && !isUnreadable && offMap !== 'automation' && !isOrganizationFolder(manifest);
  const chooseKind = () => {
    setProperties({ slug: selectedDoc.slug, choosesKind: true });
    intent.focus(() => document.querySelector<HTMLElement>('[data-testid="doc-frontmatter-kind-select"]'));
  };

  if (editing && canEditCurrent && editResolver) {
    return (
      <DocsVaultEditor
        key={`edit:${draftScope}:${selectedDoc.slug}`}
        vaultScope={draftScope}
        doc={selectedDoc}
        getDocContent={editResolver}
        onSave={(slug, content, expectedText) =>
          // A refusal reaches the editor, which stays dirty and says what happened.
          saveDoc(slug, content, { expectedText })
        }
        onClose={() => setEditing(false)}
        onSaveAsNew={isGone ? saveAsNew : null}
        // Its tab and its row left the lists with its file, so the page itself names it.
        {...(isGone ? { title: resolveLocaleDisplayName(selectedDoc.frontmatter, locale, selectedDoc.title) } : {})}
        allDocs={manifest.docs}
        note={editorNote}
        openAtLine={openAtLine}
      />
    );
  }

  return (
    <>
      <DocReadingPane
        data-testid="docs-reading-pane"
        scrollRef={readingScroll}
        outline={showOutlineRail ? { headings: outlineHeadings, activeHeadingSlug, onHeadingClick: handleHeadingNavigate } : null}
        backToTop={backToTop}
        scrollClassName="motion-swap-in"
      >
        <DocumentTop
          doc={selectedDoc}
          title={title}
          titleAnchor={titleAnchor}
          projects={projects}
          place={place}
          onOpenHolder={handleSelect}
          propertyCount={propertyCountOf(selectedDoc)}
          wayBackIsMap={wayBackIsMap}
          onOpenProperties={() => setProperties({ slug: selectedDoc.slug, choosesKind: false })}
          {...(takesKind ? { onChooseKind: chooseKind } : {})}
          actions={localVault.example ? (
            <div data-testid="docs-example-read-only" className="flex flex-none items-center gap-3">
              <span data-testid="docs-example-label" title={tExample('readOnly')} className="text-label leading-label text-[color:var(--color-text-tertiary)]">
                {tExample('readOnlyLabel')}
              </span>
              <Button size="sm" variant="outline" data-testid="docs-example-open-mine" onClick={() => void openFolder()}>
                {tExample('openMine')}
              </Button>
            </div>
          ) : canEditCurrent ? (
            <DocumentActions
              isTextWaiting={unsavedText !== null}
              onEdit={isUnreadable && unsavedText === null ? null : () => setEditing(true)}
              testIds={{ row: 'docs-file-actions', unsaved: 'docs-unsaved', edit: 'docs-edit' }}
            >
              <IconButton label={t('fileActions.rename')} tone="muted" hoverInk="strong" hoverSurface="lift" onClick={handleRenameCurrent} data-testid="docs-file-rename" className="size-8">
                <TextCursorInput size={ICON_SIZE.lg} aria-hidden />
              </IconButton>
              <IconButton label={t('fileActions.delete')} tone="muted" hoverInk="strong" hoverSurface="lift" onClick={handleDeleteCurrent} data-testid="docs-file-delete" className="size-8">
                <Trash2 size={ICON_SIZE.lg} aria-hidden />
              </IconButton>
            </DocumentActions>
          ) : null}
        />
        <PageBand
          key={`band:${selectedDoc.slug}`}
          band={band}
          busy={reviewBusy}
          onSaveFirst={saveFirst}
          acts={canEditCurrent && getDocContent ? {
            onFixLine: (line) => setEditing(true, line),
            onDecided: () => void handleReviewWrite('release'),
            onStillRight: () => void handleReviewWrite('confirm'),
          } : null}
        />
        <DocsVaultViewer
          key={`body:${selectedDoc.slug}`}
          doc={selectedDoc}
          onBodyPainted={(body) => onBodyPainted(selectedDoc.slug, body)}
          titleDrawnAbove
          vaultSlugs={vaultSlugs}
          onNavigate={handleSelect}
          getDocContent={getDocContent}
          unsavedText={unsavedText}
          getDocAddress={getDocAddress}
          getProjectAddress={getProjectAddress}
          highlightQuery={highlightQuery}
          resolveImage={resolveImage}
        />
        <DocumentEnd
          key={`end:${selectedDoc.slug}`}
          doc={selectedDoc}
          problems={isUnreadable ? null : problems}
          offMap={isUnreadable ? null : offMap}
          takesKind={takesKind}
          linkedFrom={linkedFrom}
          onNavigate={handleSelect}
          acts={canEditCurrent && !isUnreadable && getDocContent ? {
            onMoveToKindFolder: handleMoveToKindFolder,
            onGiveUid: () => void handleGiveUid(),
            onStillRight: () => void handleReviewWrite('confirm'),
          } : null}
          onSaveFirst={saveFirst}
          busy={reviewBusy}
          bandAsks={selectedReviewRow !== undefined}
        />
      </DocReadingPane>
      <DocFrontmatterBlock
        key={`frontmatter:${selectedDoc.slug}`}
        doc={selectedDoc}
        open={propertiesOpen}
        onClose={() => {
          setProperties(null);
          if (properties?.choosesKind) intent.focus(() => document.querySelector<HTMLElement>('[data-testid="doc-choose-kind"], [data-testid="doc-frontmatter-summary"]'));
        }}
        choosingKind={propertiesOpen && properties.choosesKind}
        canEdit={takesKind}
        domainOptions={domainOptions}
        onPatch={handlePatchDocFrontmatter}
        kindChangeReferrers={kindChangeReferrers}
        onNavigate={(slug) => {
          setProperties(null);
          handleSelect(slug);
        }}
        resolveRef={(token) => refSlugResolver.get(token) ?? null}
        agentActivityStatus={localVault.agentActivityStatus}
        selfEditTimestamps={localVault.selfEditTimestamps}
        wroteInAppAt={(slug, atMs) => rootPath !== null && wroteInApp(rootPath, atMs, slug)}
      />
    </>
  );
}
