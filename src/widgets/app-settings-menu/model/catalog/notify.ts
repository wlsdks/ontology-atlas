import {
  agentActivityStatus,
  agentNotifications,
  readMutedAgentNotificationKinds,
  writeMutedAgentNotificationKinds,
} from '@/shared/lib/preferences/agent-activity-preferences';
import { subscribeToPreferenceChange } from '@/shared/lib/preferences/preference-storage/preference-change-event';
import { settingPreference } from '@/shared/lib/settings/setting-preference';
import type { SettingsCatalogEntry } from '@/shared/lib/settings/settings-entry';
import { switchName } from '@/shared/lib/settings/value-names';

const onOff = switchName('nav.settingsMenu.toggleOn', 'nav.settingsMenu.toggleOff');

export const NOTIFY_CATALOG: readonly SettingsCatalogEntry[] = [
  {
    id: 'work-in-progress',
    section: 'notify',
    labelKey: 'nav.settingsMenu.agentStatusLabel',
    preference: settingPreference(agentActivityStatus),
    valueName: onOff,
  },
  {
    id: 'notifications',
    section: 'notify',
    labelKey: 'nav.settingsMenu.agentNotificationsLabel',
    preference: settingPreference(agentNotifications),
    valueName: onOff,
  },
  {
    id: 'notification-kinds',
    section: 'notify',
    labelKey: 'nav.settingsMenu.agentNotificationKindsLabel',
    // Its row is drawn only while the changes are shown at all.
    preference: {
      isChanged: () => agentNotifications.read() && readMutedAgentNotificationKinds().size > 0,
      reset: () => writeMutedAgentNotificationKinds(new Set()),
      subscribe: subscribeToPreferenceChange,
    },
    available: agentNotifications.read,
  },
];
