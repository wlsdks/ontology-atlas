export type {
  VaultDoc,
  VaultManifest,
  VaultSourceFile,
  VaultTreeNode,
} from './model/vault-manifest';
// The bundled samples are built by `scripts/docs-vault/build-docs-vault.mjs` from `docs/ontology/`
// and `samples/storefront/`. The app's door reads the store through the loader; only build-time callers
// and the public pages take the synchronous resolver, whose static JSON imports a screen must not reach.
export { resolveStaticVaultSource } from './lib/bundled-vault/static-vault-source';
export { bundledSamples } from './lib/bundled-vault/load-static-vault-source';
export { loadGatewayChangelog } from './lib/bundled-vault/load-gateway-changelog';
export type { DocumentRef, VaultDocDetail } from './store/document-detail';
export { createDocumentStore, type DocumentStore, type ReadDocumentDetails } from './store/document-store';
export {
  pinnedDocsStorageKey,
  recentDocsStorageKey,
  vaultScopeKey,
  vaultIdentityScope,
  type VaultIdentityScope,
} from './lib/vault-scope-key';
export { documentDraftScope, documentsWithUnsavedText, draftStorageKey, editorHoldsText, hasStoredDrafts, holdEditorText, inLineFeeds, isEditorHolding, subscribeEditorHolds } from './lib/editor-text';
export { carryOldDrafts, oldDraftsCarried } from './lib/old-drafts';
export { documentOfStranded, strandedDocuments, type StrandedDocument } from './lib/stranded-documents';
export {
  clearEditorDraft,
  draftAfterSave,
  carryEditorDraft,
  moveEditorDraft,
  readEditorDraft,
  resolveLoadedContent,
  settleSavedDraft,
  subscribeEditorDrafts,
  writeEditorDraft,
  type EditorDraft,
} from './lib/editor-draft';
export { bodyDraftOf, storedDraftOf, type BodyDraft } from './lib/body-draft';
export { VAULT_SOURCES_DIR } from '@/shared/lib/vault-folder/vault-sources-dir';
export { awaitsFirstPage } from './model/library-rows';
export type { LibraryOriginalLink, LibrarySourceRow, LibraryWikiPage, LibraryWriteUpLink } from './model/library-rows';
export { countWikiPages, isListedWikiPage, isWikiPage } from './lib/library/wiki-page-facts';
export { formatSourceBytes } from './lib/library/source-list-summary';
export { isKnownChanged } from './lib/library/source-changed';
export { sourceFolderOf } from './lib/library/source-folder';
export {
  projectStartKeys,
  projectKeyChanges,
  buildStarterDisplaySync,
  isStarterProjectDescription,
} from './lib/projects/project-frontmatter';
export { noteOfProject, writtenDescription } from './lib/projects/project-note';
export { projectOfRow, type FolderProject } from './lib/projects/project-of-row';
export type { VaultOntologyDerivation } from './model/vault-ontology';
export { documentNow, noteDocumentMove } from './lib/doc-navigation/document-moves';
export { movedDocument } from './lib/doc-navigation/moved-document';
export { isDocumentShown, showDocument } from './lib/doc-navigation/shown-document';
export { OPENED_FROM_NEEDS_YOU, OPENED_FROM_REVIEW, OPENED_FROM_WIKI, docsVaultAddress, isReadInWiki, openedFromProject, parseOpenedFromProject } from './lib/doc-navigation/docs-vault-address';
