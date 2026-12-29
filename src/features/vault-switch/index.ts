/** Only what crosses the boundary; the dead-code ratchet rejects re-exports with no caller. */
export { RecentVaultList } from './ui/RecentVaultList';
export { DoorRecentVaultList } from './ui/DoorRecentVaultList';
export { SwitcherHeaderFactContext, VaultSwitchChip } from './ui/VaultSwitchChip';
export { FolderPathLine } from './ui/FolderPathLine';
export { folderCountsLabel } from './ui/folder-counts-label';
export { useForgetEverything, useForgetFolders } from './model/use-forget-folders';
export { useRemovalNote } from './model/use-removal-notes';
export { countsOfFolder, recentVaultRowKey } from './lib/recent-vault-row';
export { useIsStepOfAnother } from './model/project-of-step';
export { ProjectTabsProvider } from './model/ProjectTabsProvider';
export { ProjectTabs } from './ui/project-tabs/ProjectTabs';
