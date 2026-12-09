import { ABOUT_CATALOG } from './about';
import { ADVANCED_CATALOG } from './advanced';
import { AGENTS_CATALOG } from './agents';
import { LIBRARY_CATALOG } from './library';
import { MAP_CATALOG } from './map';
import { NOTIFY_CATALOG } from './notify';
import { PRIVACY_CATALOG } from './privacy';
import { SCREEN_CATALOG } from './screen';
import type { SettingsCatalogEntry } from './settings-catalog-entry';
import { WORKSHOP_CATALOG } from './workshop';
import { WORKSPACE_CATALOG } from './workspace';

export const SETTINGS_CATALOG: readonly SettingsCatalogEntry[] = [
  ...SCREEN_CATALOG,
  ...MAP_CATALOG,
  ...WORKSHOP_CATALOG,
  ...LIBRARY_CATALOG,
  ...NOTIFY_CATALOG,
  ...AGENTS_CATALOG,
  ...PRIVACY_CATALOG,
  ...WORKSPACE_CATALOG,
  ...ABOUT_CATALOG,
  ...ADVANCED_CATALOG,
];

const SETTINGS_BY_ID: ReadonlyMap<string, SettingsCatalogEntry> = new Map(
  SETTINGS_CATALOG.map((entry) => [entry.id, entry]),
);

/** The catalog entry for `id`, or `undefined` for an id no entry carries. */
export function settingsEntryOf(id: string): SettingsCatalogEntry | undefined {
  return SETTINGS_BY_ID.get(id);
}
