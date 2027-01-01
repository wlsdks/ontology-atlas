export { LocalVaultProvider, useLocalVault, useLocalVaultActions, useLocalVaultState } from './model/vault-provider/LocalVaultProvider';
export type { LocalVaultActions, LocalVaultState } from './model/vault-provider/local-vault-context';
export { FoldersNotForgotten } from './model/local-vault/folders-not-forgotten';
export { VaultConflictError } from './model/local-vault/vault-identity-guards';
export { ownWrite } from './model/local-vault/own-write';
export type { VaultOpenOptions, VaultOpenResult } from './model/local-vault/vault-starter';
export { folderStandsAt } from './model/vault-opening/folder-is-gone';
export { starterScaffold } from './lib/starter-scaffold';
export { copyIntoSources, fileAt, takeBack, type WrittenFile } from './model/local-vault/copy-into-sources';
export { isStillAsLeft, lookAtFile, textLookedAt, type FileLook } from './model/local-vault/file-look';
export type { ReferrerListKept, ReferrerListMove, ReferrerRewriteReport } from './model/local-vault/native-edit-reply';
export type { AgentActivityStatus } from './model/agent-activity-status';
export { freshHeartbeat, isAgentTurnRunning } from './model/agent-activity-status';
export { useAgentServer } from './model/use-agent-server';
export { useSummaryFreshness } from './model/use-summary-freshness';
export {
  deniedFolderName,
  isMissingFolderError,
} from './model/vault-opening/classify-vault-access-error';
export { useDataSourceMode } from './model/vault-source/use-data-source-mode';
export { useMapAddress } from './model/vault-source/use-map-address';
export { useVaultLoadProgress } from './model/vault-opening/vault-load-progress';
export { useArrivingManifest } from './model/vault-opening/vault-arrival';
export { readReviewTime, type ReviewTime } from './model/review-mark/review-time';
export { useReviewMark } from './model/review-mark/use-review-mark';
export { useAskOpenFolder } from './model/held-folder/use-ask-open-folder';
export { useConceptTitles } from './model/use-concept-titles';
export { useAskedMap } from './model/held-folder/use-asked-map';
export { useRevisionPast, type RevisionPast } from './model/held-folder/use-revision-past';
export { useGrantedVaultFiles, type GrantedVaultFiles } from './model/vault-provider/use-granted-vault-files';
export { useOpenFolderManifest } from './model/vault-provider/use-open-folder-manifest';
export { useDocumentDraftScope } from './model/vault-source/use-document-draft-scope';
export {
  useArrivingVaultIdentityScope,
  useVaultIdentityScope,
  useVaultSessionIdentityScope,
} from './model/vault-source/use-vault-identity-scope';
export { AGENT_CLIENTS, filesForClient, type AgentClientId } from './lib/agent-clients';
export {
  buildCodexConfigTomlTemplate,
  buildClaudeMcpAddCommand,
  buildCodexMcpAddCommandTemplate,
  buildMcpConfigJson,
  buildVaultMcpEntry,
  shellQuote,
  shownVaultMcpEntry,
} from './lib/agent-mcp-config';
export type { McpEntryOnDisk } from './lib/mcp-json-entry';
export { useVaultCreateFlow, type CreationReport } from './model/vault-opening/use-vault-create-flow';
export { heldFolderOf } from './model/held-folder/held-open';
export { ontologyOfManifest, projectNoteOfManifest, projectsOfManifest } from './model/held-folder/read-held';
export { spliced } from './model/held-folder/held-lists';
