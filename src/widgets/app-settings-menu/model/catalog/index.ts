import { FEATURES } from '@/features/listed';
import type { Feature } from '@/shared/lib/features/feature';
import { settingPreference } from '@/shared/lib/settings/setting-preference';
import type { SettingsCatalogEntry, SettingsSectionId } from '@/shared/lib/settings/settings-entry';
import { switchName } from '@/shared/lib/settings/value-names';

import { SETTINGS_SECTIONS } from '../settings-sections';
import { ABOUT_CATALOG } from './about';
import { ADVANCED_CATALOG } from './advanced';
import { AGENTS_CATALOG } from './agents';
import { LIBRARY_CATALOG } from './library';
import { MAP_CATALOG } from './map';
import { NEW_TASK_CATALOG } from './new-task';
import { NOTIFY_CATALOG } from './notify';
import { PRIVACY_CATALOG } from './privacy';
import { SCREEN_CATALOG } from './screen';
import { TERMINAL_CATALOG } from './terminal';
import { WORKSHOP_CATALOG } from './workshop';
import { WORKSPACE_CATALOG } from './workspace';

const BUILT_IN: Readonly<Record<SettingsSectionId, readonly SettingsCatalogEntry[]>> = {
  screen: SCREEN_CATALOG,
  map: MAP_CATALOG,
  workshop: WORKSHOP_CATALOG,
  newTask: NEW_TASK_CATALOG,
  terminal: TERMINAL_CATALOG,
  library: LIBRARY_CATALOG,
  notify: NOTIFY_CATALOG,
  agents: AGENTS_CATALOG,
  privacy: PRIVACY_CATALOG,
  workspace: WORKSPACE_CATALOG,
  about: ABOUT_CATALOG,
  advanced: ADVANCED_CATALOG,
};

const onOffName = switchName('nav.settingsMenu.toggleOn', 'nav.settingsMenu.toggleOff');

function featureEntries({ settings }: Feature<string>): SettingsCatalogEntry[] {
  if (!settings) return [];
  const { section } = settings;
  return settings.rows.map((row) =>
    'onOff' in row ? { ...row, section, preference: settingPreference(row.onOff), valueName: onOffName } : { ...row, section },
  );
}

/** Each section's own rows, then those of the listed features, as the panes draw them. */
export const SETTINGS_CATALOG: readonly SettingsCatalogEntry[] = SETTINGS_SECTIONS.flatMap((section) => [
  ...BUILT_IN[section],
  ...FEATURES.flatMap(featureEntries).filter((entry) => entry.section === section),
]);

const SETTINGS_BY_ID: ReadonlyMap<string, SettingsCatalogEntry> = new Map(
  SETTINGS_CATALOG.map((entry) => [entry.id, entry]),
);

/** The catalog entry for `id`, or `undefined` for an id no entry carries. */
export function settingsEntryOf(id: string): SettingsCatalogEntry | undefined {
  return SETTINGS_BY_ID.get(id);
}
