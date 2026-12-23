export {
  readRecentDocs,
  pushRecentDoc,
  replaceRecentDoc,
  replaceSlug,
} from './lib/recent-docs';
export type { VaultRecentKey } from './lib/recent-docs';
export {
  readPinnedDocs,
  replacePinnedDoc,
  togglePinnedDoc,
} from './lib/pinned-docs';
export {
  DEFAULT_DOCS_TREE_GROUP,
  DEFAULT_DOCS_TREE_SORT,
} from './model/use-documents-order';
export type { DocsTreeGroup, DocsTreeSort } from './model/use-documents-order';
export { DocsVaultBacklinks } from './ui/DocsVaultBacklinks';
export { DocumentBand, type DocumentBandMark } from './ui/DocumentBand';
export { DocsVaultEditor } from './ui/DocsVaultEditor';
export { DocsVaultUnifiedPalette } from './ui/DocsVaultUnifiedPalette';
export { DocsVaultViewer } from './ui/DocsVaultViewer';
export { useWaitingDraft } from './model/use-waiting-draft';
export { moveEditorDraft } from './lib/editor/editor-draft';
export { keepEditorMode, wasLeftWriting } from './lib/editor/editor-place';
export type { VaultCommand } from './model/command';
export { bodyStartOffset } from './lib/editor/editor-text-edit';
export { DocsVaultTree } from './ui/DocsVaultTree';
export type { DocsTreeSearch } from './ui/DocsVaultTree';
