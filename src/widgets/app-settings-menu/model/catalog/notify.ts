import type { SettingsCatalogEntry } from './settings-catalog-entry';

export const NOTIFY_CATALOG: readonly SettingsCatalogEntry[] = [
  { id: 'work-in-progress', section: 'notify', labelKey: 'nav.settingsMenu.agentStatusLabel' },
  { id: 'notifications', section: 'notify', labelKey: 'nav.settingsMenu.agentNotificationsLabel' },
  { id: 'notification-kinds', section: 'notify', labelKey: 'nav.settingsMenu.agentNotificationKindsLabel' },
  { id: 'attention-waiting', section: 'notify', labelKey: 'agentAttention.settings.waitingLabel', keywordsKey: 'agentAttention.keywords.moments' },
  { id: 'attention-finished', section: 'notify', labelKey: 'agentAttention.settings.finishedLabel', keywordsKey: 'agentAttention.keywords.moments' },
  { id: 'attention-failed', section: 'notify', labelKey: 'agentAttention.settings.failedLabel', keywordsKey: 'agentAttention.keywords.moments' },
  { id: 'attention-system-notification', section: 'notify', labelKey: 'agentAttention.settings.systemLabel', keywordsKey: 'agentAttention.keywords.delivery' },
  { id: 'attention-dock', section: 'notify', labelKey: 'agentAttention.settings.dockSearchLabel', keywordsKey: 'agentAttention.keywords.delivery' },
  { id: 'attention-test', section: 'notify', labelKey: 'agentAttention.settings.testLabel', keywordsKey: 'agentAttention.keywords.test' },
];
