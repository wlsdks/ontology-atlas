import type { FixRecord, FixVerdict, PlaceId, WorkaroundPlace, WorkaroundReport, WorkaroundShape, WorkaroundWeek } from '@/shared/lib/workarounds';

import type { FixRunView } from './lens-model';

/**
 * Reports shaped like this repository's: many workarounds at the audit's commit, and the fall the
 * cleanups left. Paths and lines are real places in `src/`; the numbers are made up.
 */

const MONDAYS = ['2026-09-28', '2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14'];

/** The folder each concept's `path` sits in. */
const CONCEPT_FOLDERS: Record<string, string> = {
  'library-workspace': 'src/views/library',
  'agent-dock': 'src/widgets/agent-talk-panel',
  'ontology-map': 'src/widgets/ontology-map',
  'search-palette': 'src/widgets/search-palette',
};

function place(
  id: PlaceId,
  count: number,
  before: number | null,
  rank: WorkaroundPlace['rank'],
  shapes: [WorkaroundShape, number, string, number, string, string?][],
): WorkaroundPlace {
  const conceptId = id.startsWith('concept:') ? id.slice('concept:'.length) : null;
  const folder = id.startsWith('folder:') ? id.slice('folder:'.length) : (CONCEPT_FOLDERS[conceptId!] ?? `src/widgets/${conceptId}`);
  const files = new Map<string, number>();
  for (const [, n, file] of shapes) files.set(file, (files.get(file) ?? 0) + n);
  return {
    id,
    conceptId,
    folder,
    count,
    countEightWeeksAgo: before,
    rank,
    // Rust names `fixBranch`; these ids hold only letters, digits, `-` and `/`, so it reads plainly.
    shapes: shapes.map(([shape, n, file, line, text, rule]) => ({
      shape,
      count: n,
      ...(rule ? { rule } : {}),
      example: { shape, file, line, text, ...(rule ? { rule } : {}) },
      fixBranch: `atlas/fix-${shape}-${id.slice(id.indexOf(':') + 1).replaceAll('/', '-')}`,
    })),
    files: [...files].map(([file, n]) => ({ file, count: n })).sort((a, b) => b.count - a.count),
  };
}

const MANY_PLACES: WorkaroundPlace[] = [
  place('folder:src/views/change-briefing', 37, 22, 1, [
    ['focusLater', 31, 'src/views/change-briefing/ui/BriefingList.tsx', 88, 'requestAnimationFrame(() => rowRef.current?.focus());'],
    ['stateLater', 4, 'src/views/change-briefing/ui/BriefingHeader.tsx', 41, 'setTimeout(() => setOpen(true), 0);'],
    ['lintOff', 2, 'src/views/change-briefing/model/use-briefing.ts', 17, '// eslint-disable-next-line react-hooks/exhaustive-deps', 'react-hooks/exhaustive-deps'],
  ]),
  place('concept:library-workspace', 21, 18, 2, [
    ['stateLater', 12, 'src/views/library/ui/LibraryGrid.tsx', 133, 'queueMicrotask(() => setDrawn(true));'],
    ['swallowed', 9, 'src/views/library/model/read-sources.ts', 52, 'const text = await readText(path).catch(() => null);'],
  ]),
  place('concept:agent-dock', 14, 15, 3, [
    ['waitLayout', 8, 'src/widgets/agent-talk-panel/ui/ChatScroller.tsx', 64, 'requestAnimationFrame(() => setHeight(node.scrollHeight));'],
    ['waitStore', 6, 'src/widgets/agent-talk-panel/model/use-chat-store.ts', 210, 'setTimeout(() => flushPending(), 0);'],
  ]),
  place('folder:src/views/work-status', 9, 2, 4, [
    ['retryFrames', 9, 'src/views/work-status/ui/StatusBoard.tsx', 77, 'const retry = (n: number) => requestAnimationFrame(() => (n > 0 ? retry(n - 1) : measure()));'],
  ]),
  place('concept:ontology-map', 6, 9, 5, [
    ['emptyCatch', 4, 'src/widgets/ontology-map/model/read-layout.ts', 30, 'catch {}'],
    ['focusLater', 2, 'src/widgets/ontology-map/ui/MapSearch.tsx', 58, 'nextFrame(() => input.current?.focus());'],
  ]),
  place('concept:search-palette', 3, 3, null, [['focusLater', 3, 'src/widgets/search-palette/ui/Palette.tsx', 40, 'requestAnimationFrame(() => input.focus());']]),
];

function weeks(totals: number[], places: WorkaroundPlace[]): WorkaroundWeek[] {
  const sum = places.reduce((total, entry) => total + entry.count, 0);
  return totals.map((total, index) => {
    const byPlace: Record<PlaceId, number> = {};
    places.forEach((entry, order) => {
      const count = Math.round((total * entry.count) / sum) + ((index + order) % 3) - 1;
      if (count > 0) byPlace[entry.id] = count;
    });
    return { weekStart: MONDAYS[MONDAYS.length - totals.length + index]!, commit: `c0ffee${index}`, total, byPlace };
  });
}

const base = { status: 'ready', unreadable: 0, historyStart: null, head: 'dd8a5cac4e' } as const;

/** Some or many: ranked five, off-map rows among them, a rise over eight weeks. */
export const manyReport: WorkaroundReport = {
  ...base,
  total: 90,
  filesCounted: 2871,
  offMapTotal: 46,
  places: MANY_PLACES,
  weeks: weeks([51, 55, 58, 62, 61, 66, 70, 74, 79, 83, 86, 90], MANY_PLACES),
};

const CALM_PLACES: WorkaroundPlace[] = [
  place('concept:library-workspace', 2, 21, 1, [['swallowed', 2, 'src/views/library/model/read-sources.ts', 52, 'const text = await readText(path).catch(() => null);']]),
  place('folder:src/views/change-briefing', 1, 37, 2, [
    ['lintOff', 1, 'src/views/change-briefing/model/use-briefing.ts', 17, '// eslint-disable-next-line react-hooks/exhaustive-deps', 'react-hooks/exhaustive-deps'],
  ]),
];

/** Few, after a fall: this repository after the cleanups. */
export const calmReport: WorkaroundReport = {
  ...base,
  total: 3,
  filesCounted: 2871,
  offMapTotal: 1,
  places: CALM_PLACES,
  weeks: weeks([218, 214, 209, 205, 199, 192, 188, 181, 97, 41, 12, 3], MANY_PLACES).map((week, index, all) =>
    index === all.length - 1 ? { ...week, byPlace: { 'concept:library-workspace': 2, 'folder:src/views/change-briefing': 1 } } : week,
  ),
};

/** No workarounds: the strip still shows the weeks before. */
export const noneReport: WorkaroundReport = {
  ...calmReport,
  total: 0,
  offMapTotal: 0,
  places: [],
  weeks: calmReport.weeks.map((week, index, all) => (index === all.length - 1 ? { ...week, total: 0, byPlace: {} } : week)),
};

/** A history shorter than twelve weeks, with files left out. */
export const shortReport: WorkaroundReport = {
  ...manyReport,
  unreadable: 3,
  weeks: manyReport.weeks.slice(-5),
  historyStart: '2026-11-17',
};

export const noRepositoryReport: WorkaroundReport = {
  ...base,
  status: 'noRepository',
  total: 0,
  filesCounted: 0,
  offMapTotal: 0,
  places: [],
  weeks: [],
  head: '',
};

export const noLanguageReport: WorkaroundReport = { ...noRepositoryReport, status: 'noLanguage', head: 'dd8a5cac4e' };

/** The working tree counted, five of twelve weeks in. */
export const countingReport: WorkaroundReport = { ...manyReport, weeks: manyReport.weeks.slice(0, 5) };

const LIBRARY: PlaceId = 'concept:library-workspace';

export function fixRecord(overrides: Partial<FixRecord> = {}): FixRecord {
  return {
    fixId: 'atlas/fix-stateLater-library-workspace',
    branch: 'atlas/fix-stateLater-library-workspace',
    worktree: '/Users/me/Library/Application Support/Ontology Atlas/fix-worktrees/atlas-3f9a1c2e/fix-stateLater-library-workspace',
    placeId: LIBRARY,
    shape: 'stateLater',
    state: 'open',
    verdict: null,
    ...overrides,
  };
}

export function fixRun(overrides: Partial<FixRunView> = {}): FixRunView {
  return {
    placeId: LIBRARY,
    shape: 'stateLater',
    phase: 'working',
    agent: 'Claude Code',
    branch: 'atlas/fix-stateLater-library-workspace',
    minutes: 4,
    ...overrides,
  };
}

/** A fix whose check failed on the old code and passed on the new: the twelve `stateLater` lines of the library are gone. */
export const fixedVerdict: Extract<FixVerdict, { kind: 'fixed' }> = {
  kind: 'fixed',
  before: 21,
  after: 9,
  check: 'src/views/library/ui/LibraryGrid.test.tsx',
  removed: [
    { shape: 'stateLater', file: 'src/views/library/ui/LibraryGrid.tsx', line: 133, text: 'queueMicrotask(() => setDrawn(true));' },
    ...Array.from({ length: 11 }, (_, index) => ({
      shape: 'stateLater' as const,
      file: 'src/views/library/ui/LibraryShelf.tsx',
      line: 40 + index * 6,
      text: 'setTimeout(() => setReady(true), 0);',
    })),
  ],
};

/** After that fix merged: the checkout's count has settled at 9 for the library, 12 fewer overall. */
export const mergedReport: WorkaroundReport = {
  ...manyReport,
  total: manyReport.total - 12,
  places: manyReport.places
    .map((entry) =>
      entry.id === 'concept:library-workspace'
        ? { ...entry, count: 9, shapes: entry.shapes.filter((shape) => shape.shape !== 'stateLater'), files: entry.files.filter((file) => !file.file.endsWith('LibraryGrid.tsx')) }
        : entry,
    )
    .sort((a, b) => b.count - a.count || (a.id < b.id ? -1 : 1))
    .map((entry, index) => ({ ...entry, rank: index < 5 ? ((index + 1) as WorkaroundPlace['rank']) : null })),
};

export const LIBRARY_PLACE = LIBRARY;
