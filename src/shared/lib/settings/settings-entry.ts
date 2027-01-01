import type { AppAddress } from '@/shared/lib/navigation/app-address';

import type { SettingPreference } from './setting-preference';

export type SettingsScope = 'computer' | 'folder' | 'app';

export type SettingsSectionId =
  | 'screen'
  | 'agents'
  | 'newTask'
  | 'gitAccounts'
  | 'terminal'
  | 'notify'
  | 'map'
  | 'shortcuts'
  | 'privacy'
  | 'workspace'
  | 'about';

export const SETTINGS_SECTION_SCOPE: Readonly<Record<SettingsSectionId, SettingsScope>> = {
  screen: 'computer',
  map: 'computer',
  shortcuts: 'computer',
  newTask: 'computer',
  gitAccounts: 'computer',
  terminal: 'computer',
  notify: 'computer',
  agents: 'computer',
  privacy: 'computer',
  workspace: 'folder',
  about: 'app',
};

export type SettingId = string;

/** What names one value of a setting: a message's full key and arguments, or the person's own text as it is. */
export type SettingValueName = { key: string; values?: Record<string, string | number> } | { text: string };

export interface SettingsCatalogEntry {
  id: SettingId;
  section: SettingsSectionId;
  labelKey: string;
  keywordsKey?: string;
  /** The screen the entry opens instead of a settings section. */
  address?: AppAddress;
  /** The value's default and reset; rows with one show a changed mark and a reset. */
  preference?: SettingPreference;
  /** Its default lets an agent ask less, reads by itself or keeps less, so the bulk reset leaves it to a press of its own. */
  resetsAlone?: true;
  /** Names a value of `preference`, so the changed list reads "default → now"; `null` for none. */
  valueName?: (value: unknown) => SettingValueName | null;
  /** Whose value it is, where that is narrower than its section's scope, such as one project. */
  scopeName?: () => string | null;
  /**
   * Whether the entry's row is drawn now; absent means always. Search leaves an unavailable entry
   * out, so a result never opens onto a pane without its row. Read again on each preference change.
   */
  available?: () => boolean;
}
