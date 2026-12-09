import type { AppAddress } from '@/shared/lib/navigation/app-address';

import type { SettingPreference } from '../setting-preference';

export type SettingsScope = 'computer' | 'folder' | 'app';

export type SettingsSectionId =
  | 'screen'
  | 'map'
  | 'workshop'
  | 'library'
  | 'notify'
  | 'agents'
  | 'privacy'
  | 'workspace'
  | 'about'
  | 'advanced';

export const SETTINGS_SECTION_SCOPE: Readonly<Record<SettingsSectionId, SettingsScope>> = {
  screen: 'computer',
  map: 'computer',
  workshop: 'computer',
  library: 'computer',
  notify: 'computer',
  agents: 'computer',
  privacy: 'computer',
  workspace: 'folder',
  about: 'app',
  advanced: 'app',
};

export type SettingId = string;

export interface SettingsCatalogEntry {
  id: SettingId;
  section: SettingsSectionId;
  labelKey: string;
  keywordsKey?: string;
  /** The screen the entry opens instead of a settings section. */
  address?: AppAddress;
  /** The value's default and reset; rows with one show a changed mark and a reset. */
  preference?: SettingPreference;
}
