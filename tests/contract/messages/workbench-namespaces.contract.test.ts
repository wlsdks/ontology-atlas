import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { FEATURES } from '@/features/listed';
import { namespaceFiles, pageEntries, translationReads } from '@/tests/helpers/translation-reads';
import { SETTINGS_CATALOG } from '@/widgets/app-settings-menu/model/catalog';

import { FEATURE_NAMESPACES } from '@/i18n/workbench-catalog';
import { COMPUTER_NAMESPACES, LAYOUT_NAMESPACES, NEW_WORKTREE_NAMESPACES, OUTSIDE_LENS_NAMESPACES, SCREEN_NAMESPACES, TALK_NAMESPACES, workbenchNamespacesFor } from '@/i18n/workbench-namespaces';

/**
 * A screen renders inside the layout's messages plus its own, so a module that reads a namespace neither
 * list names shows a raw key. The walk starts at the layout and at each screen route
 * (`translationReads`), and counts the route heads `PageTitle` reads.
 */

const ROOT = process.cwd();
const APP_ROUTES = path.join(ROOT, 'src', 'app', 'routes', '$locale', '_app');
const LAYOUT = path.join(ROOT, 'src', 'app', 'router', 'AppLocaleLayout.tsx');

/** Reads the walk cannot name, each with the place that names its namespaces instead. */
const NAMED_ELSEWHERE = {
  // The title namespace comes from the route head, which the walk counts.
  'src/app/router/PageTitle.tsx': [],
  // The settings search reads the keys its catalog lists.
  'src/widgets/app-settings-menu/ui/SettingsNav.tsx': SETTINGS_CATALOG.flatMap((entry) => [entry.labelKey, entry.keywordsKey ?? []].flat()),
  // A feature's own words, which all start with its id.
  'src/widgets/app-settings-menu/ui/FeatureSettings.tsx': FEATURES.flatMap(({ settings }) => settings?.rows.map((row) => row.labelKey) ?? []),
  // The words of each listed feature's action on the map, which start with its id too.
  'src/views/home/model/map-features/use-map-features.tsx': FEATURES.flatMap(({ map }) => map?.action.labelKey ?? []),
  // The changed list and the search name values by the keys each entry's value names give; every value shares its default's namespace.
  'src/widgets/app-settings-menu/ui/use-value-text.ts': SETTINGS_CATALOG.flatMap((entry) => {
    const name = entry.preference?.value ? entry.valueName?.(entry.preference.value.fallback) : null;
    return name && 'key' in name ? [name.key] : [];
  }),
} satisfies Record<string, readonly string[]>;

/** The panel each `feature.ts` loads for the map: every screen lists the features, and only the map draws it. */
const MAP_ROUTES: readonly string[] = ['/$locale/_app/', '/$locale/_app/topology'];
const MAP_PANELS = new Set(globSync('src/features/*/feature.ts', { cwd: ROOT }).flatMap((file) => {
  const panel = /^ {4}panel: \(\) => import\('(\.\/[^']+)'\)/m.exec(readFileSync(path.join(ROOT, file), 'utf8'))?.[1];
  return panel ? [path.join(ROOT, path.dirname(file), `${panel}.tsx`)] : [];
}));

/** The app's talk, which its frame fetches after the first screen together with its own words. */
const TALK_PIECE = path.join(ROOT, 'src', 'app', 'talk', 'TalkPiece.tsx');

/** The panel of this computer, which the bar fetches at its first press together with its own words. */
const COMPUTER_PIECE = path.join(ROOT, 'src', 'app', 'providers', 'ComputerPanelPiece.tsx');

/** The window for a new worktree, fetched at its first press on a screen that is not Work together with its own words. */
const NEW_WORKTREE_PIECE = path.join(ROOT, 'src', 'app', 'providers', 'NewWorktreePiece.tsx');

/** The Work screen, of which the arrival after a closed time has the tasks read and draws nothing. */
const WORK_SCREEN = path.join(ROOT, 'src', 'views', 'work-status', 'index.ts');

/** The list of scopes tickets went beyond, which the map fetches as its lens opens together with its own words. */
const OUTSIDE_LENS_PIECE = path.join(ROOT, 'src', 'views', 'home', 'ui', 'map-panels', 'OutsideLensSeat.tsx');

function readsOf(entry: string, drawnElsewhere = new Set<string>()) {
  const { namespaces, unreadable, modules } = translationReads([entry], { headNamespaces: true, drawnElsewhere });
  const unexplained = [...unreadable].filter((issue) => !Object.keys(NAMED_ELSEWHERE).some((file) => issue.startsWith(`${file}:`)));
  const explained = Object.entries(NAMED_ELSEWHERE).flatMap(([file, keys]) => ([...unreadable].some((issue) => issue.startsWith(`${file}:`)) ? keys : []));
  return { files: namespaceFiles([...namespaces, ...explained]), unexplained, modules };
}

/** Each route module that renders a screen, by the id its `createFileRoute` names. */
function screenRoutes(): Map<string, string> {
  const screens = new Map<string, string>();
  for (const file of pageEntries(APP_ROUTES)) {
    if (file === path.join(APP_ROUTES, 'route.tsx')) continue;
    const text = readFileSync(file, 'utf8');
    if (!/\bcomponent:/.test(text)) continue;
    const id = /createFileRoute\('([^']+)'\)/.exec(text)?.[1];
    if (id) screens.set(id, file);
  }
  return screens;
}

describe('workbench message namespaces', () => {
  const layout = readsOf(LAYOUT, new Set([...MAP_PANELS, TALK_PIECE, COMPUTER_PIECE, NEW_WORKTREE_PIECE, WORK_SCREEN]));
  const screens = screenRoutes();

  it('probe: the walks reach the layout and every screen', () => {
    expect(layout.modules, 'modules the layout reaches').toBeGreaterThan(300);
    expect(screens.size, 'screen routes').toBeGreaterThanOrEqual(13);
    expect(screens.has('/$locale/_app/library')).toBe(true);
    expect(MAP_PANELS.size, 'the panel of every feature on the map').toBe(FEATURES.filter(({ map }) => map).length);
  });

  it('the layout loads exactly the namespaces its tree reads', () => {
    expect(layout.unexplained).toEqual([]);
    // The layout loads the words of every feature, and one that a single screen draws is read there.
    const own = layout.files.filter((namespace) => !FEATURE_NAMESPACES.includes(namespace));
    expect([...LAYOUT_NAMESPACES].sort(), 'Edit LAYOUT_NAMESPACES in src/i18n/workbench-namespaces.ts to this list.').toEqual(own);
  });

  it('the talk brings exactly what it reads beyond the layout', () => {
    const talk = readsOf(TALK_PIECE);
    expect(talk.unexplained).toEqual([]);
    const own = talk.files.filter((namespace) => ![...LAYOUT_NAMESPACES, ...FEATURE_NAMESPACES].includes(namespace));
    expect([...TALK_NAMESPACES].sort(), 'Edit TALK_NAMESPACES in src/i18n/workbench-namespaces.ts to this list.').toEqual(own);
  });

  it('the panel of this computer brings exactly what it reads beyond the layout', () => {
    const computer = readsOf(COMPUTER_PIECE);
    expect(computer.unexplained).toEqual([]);
    const own = computer.files.filter((namespace) => ![...LAYOUT_NAMESPACES, ...FEATURE_NAMESPACES].includes(namespace));
    expect([...COMPUTER_NAMESPACES].sort(), 'Edit COMPUTER_NAMESPACES in src/i18n/workbench-namespaces.ts to this list.').toEqual(own);
  });

  it('the window for a new worktree brings exactly what it reads beyond the layout', () => {
    const window = readsOf(NEW_WORKTREE_PIECE);
    expect(window.unexplained).toEqual([]);
    const own = window.files.filter((namespace) => ![...LAYOUT_NAMESPACES, ...FEATURE_NAMESPACES].includes(namespace));
    expect([...NEW_WORKTREE_NAMESPACES].sort(), 'Edit NEW_WORKTREE_NAMESPACES in src/i18n/workbench-namespaces.ts to this list.').toEqual(own);
  });

  it('the list of scopes tickets went beyond brings exactly what it reads beyond the map', () => {
    const list = readsOf(OUTSIDE_LENS_PIECE);
    expect(list.unexplained).toEqual([]);
    const ofMap: readonly string[] = [...LAYOUT_NAMESPACES, ...SCREEN_NAMESPACES['/$locale/_app/topology'], ...FEATURE_NAMESPACES];
    const own = list.files.filter((namespace) => !ofMap.includes(namespace));
    expect([...OUTSIDE_LENS_NAMESPACES].sort(), 'Edit OUTSIDE_LENS_NAMESPACES in src/i18n/workbench-namespaces.ts to this list.').toEqual(own);
  });

  it('each screen loads exactly what it reads beyond the layout', () => {
    const listed = Object.fromEntries(Object.entries(SCREEN_NAMESPACES).map(([id, namespaces]) => [id, [...namespaces].sort()]));
    const read: Record<string, string[]> = {};
    for (const [id, file] of screens) {
      const reads = readsOf(file, MAP_ROUTES.includes(id) ? new Set([OUTSIDE_LENS_PIECE]) : MAP_PANELS);
      expect(reads.unexplained, id).toEqual([]);
      const own = reads.files.filter((namespace) => ![...LAYOUT_NAMESPACES, ...FEATURE_NAMESPACES].includes(namespace));
      if (own.length > 0) read[id] = own;
    }
    expect(listed, 'Edit SCREEN_NAMESPACES in src/i18n/workbench-namespaces.ts to this table.').toEqual(read);
  });

  it('every listed namespace is a file in each locale', () => {
    const named = new Set([...LAYOUT_NAMESPACES, ...TALK_NAMESPACES, ...FEATURE_NAMESPACES, ...Object.values(SCREEN_NAMESPACES).flat()]);
    for (const locale of ['en', 'ko', 'ja', 'zh']) {
      const files = Object.keys(JSON.parse(readFileSync(path.join(ROOT, 'messages', `${locale}.json`), 'utf8')) as object);
      expect([...named].filter((namespace) => !files.includes(namespace)), locale).toEqual([]);
    }
  });

  it('a screen fetches the layout’s namespaces and its own, and no other screen’s', () => {
    const library = workbenchNamespacesFor(['__root__', '/$locale', '/$locale/_app', '/$locale/_app/library']);
    expect(library).toEqual(expect.arrayContaining([...LAYOUT_NAMESPACES, ...SCREEN_NAMESPACES['/$locale/_app/library']]));
    expect(library).not.toContain('workStatus');
    expect(new Set(library).size).toBe(library.length);
  });
});
