import { DESTINATION_ADDRESS, MCP_CONNECTORS_ADDRESS } from '@/shared/config/destinations';
import type { SettingsCatalogEntry } from '@/shared/lib/settings/settings-entry';

export const WORKSPACE_CATALOG: readonly SettingsCatalogEntry[] = [
  {
    id: 'folder',
    section: 'workspace',
    labelKey: 'settingsFolder.folderLabel',
    keywordsKey: 'settingsFolder.keywords.folder',
  },
  {
    id: 'folder-path',
    section: 'workspace',
    labelKey: 'settingsFolder.pathLabel',
    keywordsKey: 'settingsFolder.keywords.path',
  },
  {
    id: 'folder-shape',
    section: 'workspace',
    labelKey: 'settings.workspaceShapeLabel',
    keywordsKey: 'settingsFolder.keywords.shape',
  },
  {
    id: 'folder-reset',
    section: 'workspace',
    labelKey: 'settings.workspaceReset.label',
    keywordsKey: 'settingsFolder.keywords.reset',
  },
  {
    id: 'folder-meaning-source',
    section: 'workspace',
    labelKey: 'settingsGathered.meaning.group',
    keywordsKey: 'settingsGathered.meaning.sourceKeywords',
  },
  {
    id: 'folder-meaning-pause',
    section: 'workspace',
    labelKey: 'settingsGathered.meaning.pauseSearchLabel',
    keywordsKey: 'settingsGathered.meaning.pauseKeywords',
  },
  {
    id: 'folder-documents',
    section: 'workspace',
    labelKey: 'settingsFolder.documentsTitle',
    keywordsKey: 'settingsFolder.keywords.documents',
  },
  {
    id: 'folder-import',
    section: 'workspace',
    labelKey: 'ontologyBlocks.importAction',
    keywordsKey: 'settingsFolder.keywords.import',
  },
  {
    id: 'folder-connectors',
    section: 'workspace',
    labelKey: 'settingsFolder.kept.connectors',
    keywordsKey: 'settingsFolder.keywords.connectors',
    address: MCP_CONNECTORS_ADDRESS,
  },
  {
    id: 'folder-schedules',
    section: 'workspace',
    labelKey: 'settingsFolder.kept.schedules',
    keywordsKey: 'settingsFolder.keywords.schedules',
    address: DESTINATION_ADDRESS.automations,
  },
  {
    id: 'folder-git',
    section: 'workspace',
    labelKey: 'settingsFolder.kept.git',
    keywordsKey: 'settingsFolder.keywords.git',
    address: DESTINATION_ADDRESS.git,
  },
  {
    id: 'folder-commit-author',
    section: 'workspace',
    labelKey: 'atlasGit.account.author',
    keywordsKey: 'settingsFolder.keywords.commitAuthor',
  },
  {
    id: 'folder-project-sources',
    section: 'workspace',
    labelKey: 'settingsFolder.kept.projectSources',
    keywordsKey: 'settingsFolder.keywords.projectSources',
    address: DESTINATION_ADDRESS.projects,
  },
];
