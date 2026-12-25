import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { FEATURES } from '@/features/listed';
import { screenPathOf, type AppAddress } from '@/shared/lib/navigation/app-address';
import { SETTINGS_CATALOG } from '@/widgets/app-settings-menu/model/catalog';
import { SETTINGS_SECTION_SCOPE } from '@/shared/lib/settings/settings-entry';
import { SETTINGS_SECTIONS } from '@/widgets/app-settings-menu/model/settings-sections';

import { readRouteAddresses } from '../routes/read-route-addresses';

// The row for closing the window is on a Mac alone, and only in a build that stays after it.
vi.hoisted(() => {
  vi.stubEnv('ATLAS_PUBLIC_STAYS_AFTER_CLOSING', 'on');
  vi.stubGlobal('navigator', { userAgent: 'Macintosh' });
});

/** Where rows are drawn: the sheet's panes, and the groups of the features that stand in one folder. */
const ROW_FOLDERS = ['src/widgets/app-settings-menu/ui', 'src/features'];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

function anchoredIds(): Set<string> {
  const ids = new Set<string>();
  for (const file of ROW_FOLDERS.flatMap(sourceFiles)) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/(?:settingId|data-setting-id)="([A-Za-z.-]+)"/g)) ids.add(match[1]!);
  }
  return ids;
}

type Catalog = Record<string, unknown>;

const catalog = (locale: string) => JSON.parse(readFileSync(join('messages', `${locale}.json`), 'utf8')) as Catalog;

function at(messages: Catalog, path: string): unknown {
  return path.split('.').reduce<unknown>(
    (node, key) => (node && typeof node === 'object' ? (node as Catalog)[key] : undefined),
    messages,
  );
}

/** A door's screen is a route file, so the press opens a screen rather than the not-found page. */
function knownAddress(address: AppAddress): boolean {
  const screen = screenPathOf(address).replace(/(.)\/$/, '$1');
  return readRouteAddresses().some((route) => route.address === screen);
}

describe('settings catalog', () => {

  it('gives each row an id of its own', () => {
    const ids = SETTINGS_CATALOG.map(({ id }) => id);
    expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
  });

  it('matches the rows the panes anchor, both ways', () => {
    const anchored = anchoredIds();
    for (const { settings } of FEATURES) if (settings && !settings.group) for (const { id } of settings.rows) anchored.add(id);
    expect(anchored.size).toBeGreaterThan(30);
    const listed = new Set(SETTINGS_CATALOG.map((entry) => entry.id));
    expect([...listed].filter((id) => !anchored.has(id)), 'catalog entries no pane draws').toEqual([]);
    expect([...anchored].filter((id) => !listed.has(id)), 'anchored rows missing from the catalog').toEqual([]);
  });

  it.each(['en', 'ko'])('resolves every label, keyword and section sentence in %s', (locale) => {
    const messages = catalog(locale);
    const missing: string[] = [];
    for (const entry of SETTINGS_CATALOG) {
      for (const key of [entry.labelKey, entry.keywordsKey]) {
        if (key !== undefined && typeof at(messages, key) !== 'string') missing.push(key);
      }
    }
    for (const section of SETTINGS_SECTIONS) {
      for (const key of [
        `nav.settingsMenu.section.${section}`,
        `nav.settingsMenu.sectionPurpose.${section}`,
        `nav.settingsMenu.scope.${SETTINGS_SECTION_SCOPE[section]}`,
      ]) {
        if (typeof at(messages, key) !== 'string') missing.push(key);
      }
    }
    expect(missing).toEqual([]);
    const named = Object.keys(at(messages, 'nav.settingsMenu.section') as Catalog);
    expect(named.sort(), 'a name left behind by a removed section').toEqual([...SETTINGS_SECTIONS].sort());
  });

  it('sends every door to a known destination', () => {
    const doors = SETTINGS_CATALOG.filter((entry) => entry.address !== undefined);
    expect(doors.length).toBeGreaterThan(3);
    expect(doors.filter((entry) => !knownAddress(entry.address!)).map((entry) => entry.id)).toEqual([]);
  });
});
