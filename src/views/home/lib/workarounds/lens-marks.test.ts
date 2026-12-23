import { describe, expect, it } from 'vitest';

import type { KnowledgeGraphNode } from '@/entities/knowledge-graph';
import type { FixRecord, PlaceId, WorkaroundPlace, WorkaroundReport, WorkaroundWeek } from '@/shared/lib/workarounds';

import { chipOf, marksOfReport, marksOfWeek, marksOnMap, nodesByDocument, placeOfRank, withSteps } from './lens-marks';

function place(id: PlaceId, count: number, rank: WorkaroundPlace['rank']): WorkaroundPlace {
  return {
    id,
    conceptId: id.startsWith('concept:') ? id.slice('concept:'.length) : null,
    folder: `src/${id.slice(id.indexOf(':') + 1)}`,
    count,
    countEightWeeksAgo: null,
    rank,
    shapes: [],
    files: [],
  };
}

function week(weekStart: string, total: number, byPlace: Record<PlaceId, number> = {}): WorkaroundWeek {
  return { weekStart, commit: weekStart, total, byPlace };
}

const PLACES = [
  place('folder:views/change-briefing', 37, 1),
  place('concept:library-workspace', 21, 2),
  place('concept:agent-dock', 14, 3),
  place('folder:views/work-status', 9, 4),
  place('concept:ontology-map', 6, 5),
  place('concept:search-palette', 2, null),
];

function report(overrides: Partial<WorkaroundReport> = {}): WorkaroundReport {
  return {
    status: 'ready',
    total: 89,
    filesCounted: 2800,
    unreadable: 0,
    offMapTotal: 46,
    places: PLACES,
    weeks: [],
    historyStart: null,
    head: 'abc',
    ...overrides,
  };
}

describe('the map marks the lens draws', () => {
  it('numbers the mapped places with the rank the list shows, and leaves off-map places to the list', () => {
    expect(marksOfReport(report())).toEqual([
      { conceptId: 'library-workspace', count: 21, rank: 2 },
      { conceptId: 'agent-dock', count: 14, rank: 3 },
      { conceptId: 'ontology-map', count: 6, rank: 5 },
      { conceptId: 'search-palette', count: 2, rank: null },
    ]);
    expect(placeOfRank(report(), 1)).toBe('folder:views/change-briefing');
    expect(placeOfRank(report(), 5)).toBe('concept:ontology-map');
  });

  it('dims nothing when nothing is counted or there is no repository', () => {
    expect(marksOfReport(report({ total: 0, places: [] }))).toBeNull();
    expect(marksOfReport(report({ status: 'noRepository', places: [] }))).toBeNull();
  });

  it("ranks a past week's places most first, then by id, as the list does", () => {
    const marks = marksOfWeek(
      week('2026-10-05', 30, { 'concept:b': 10, 'concept:a': 10, 'folder:src/x': 12, 'concept:c': 0 }),
    );
    expect(marks).toEqual([
      { conceptId: 'a', count: 10, rank: 2 },
      { conceptId: 'b', count: 10, rank: 3 },
    ]);
  });

  it('steps a fallen count down once and keeps the step while weeks arrive', () => {
    const before = withSteps(marksOfReport(report()), null);
    const fallen = report({ places: PLACES.map((p) => (p.id === 'concept:library-workspace' ? { ...p, count: 9 } : p)) });
    const stepped = withSteps(marksOfReport(fallen), before);
    expect(stepped?.find((mark) => mark.conceptId === 'library-workspace')).toMatchObject({ count: 9, stepFrom: 21 });
    const again = withSteps(marksOfReport({ ...fallen, weeks: [week('2026-12-14', 77)] }), stepped);
    expect(again?.find((mark) => mark.conceptId === 'library-workspace')?.stepFrom).toBe(21);
    expect(again?.find((mark) => mark.conceptId === 'agent-dock')?.stepFrom).toBeUndefined();
  });
});

describe('a tie among the ranked places', () => {
  it('is marked level now and in a past week, off-map places counted too', () => {
    const places = report().places.filter((place) => place.rank !== null).map((place) => ({ ...place, count: 2 }));
    expect(marksOfReport(report({ places }))?.every((mark) => mark.level === true)).toBe(true);
    const uneven = places.map((place, index) => (index === 0 ? { ...place, count: 3 } : place));
    expect(marksOfReport(report({ places: uneven }))?.some((mark) => mark.level)).toBe(false);
    expect(marksOfWeek({ weekStart: '2026-12-14', commit: 'c', total: 4, byPlace: { 'concept:capabilities/a': 2, 'concept:capabilities/b': 2 } })?.every((mark) => mark.level === true)).toBe(true);
  });
});

describe('the chip', () => {
  const twelveWeeks = (first: number) =>
    Array.from({ length: 12 }, (_, index) => week(`2026-${String(9 + Math.floor(index / 4)).padStart(2, '0')}-0${(index % 4) + 1}`, index === 3 ? first : 50));

  it('counts first, then shows the total and the change over eight weeks', () => {
    expect(chipOf(null, { week: 1 }, [])).toEqual({ kind: 'counting', week: 1 });
    expect(chipOf(report({ total: 89, weeks: twelveWeeks(66) }), null, [])).toEqual({
      kind: 'count',
      count: 89,
      change: { direction: 'up', amount: 23, since: '2026-09-10' },
      fixesWaiting: 0,
    });
  });

  it('dates the change at the end of the baseline week, where its snapshot commit was taken, across a month', () => {
    // The week of Monday 2026-10-26 is counted at its last commit, as late as Sunday 2026-11-01.
    const weeks = Array.from({ length: 9 }, (_, index) => {
      const monday = new Date(Date.UTC(2026, 9, 26 + index * 7)).toISOString().slice(0, 10);
      return week(monday, index === 0 ? 40 : 45);
    });
    const chip = chipOf(report({ total: 45, weeks }), null, []);
    expect(chip?.kind === 'count' && chip.change).toEqual({ direction: 'up', amount: 5, since: '2026-11-01' });
  });

  it('shows no chip without a repository, or at zero after eight still weeks', () => {
    expect(chipOf(report({ status: 'noRepository', places: [] }), null, [])).toBeNull();
    expect(chipOf(report({ total: 0, places: [], weeks: twelveWeeks(0) }), null, [])).toBeNull();
    expect(chipOf(report({ total: 0, places: [], weeks: twelveWeeks(5) }), null, [])).toMatchObject({ change: { direction: 'down', amount: 5 } });
  });

  it('counts the judged fixes still waiting to merge', () => {
    const fix = (state: FixRecord['state'], fixed: boolean): FixRecord => ({
      fixId: `atlas/fix-${state}`,
      branch: `atlas/fix-${state}`,
      worktree: '/tmp/w',
      placeId: 'concept:agent-dock',
      shape: 'focusLater',
      state,
      verdict: fixed ? { kind: 'fixed', before: 14, after: 2, removed: [], check: 'x.test.ts' } : { kind: 'noCheck' },
    });
    expect(chipOf(report(), null, [fix('open', true), fix('merged', true), fix('open', false)])).toMatchObject({ fixesWaiting: 1 });
  });
});

describe('nodesByDocument', () => {
  const node = (over: Partial<KnowledgeGraphNode>) => ({ evidenceIds: [], ...over }) as unknown as KnowledgeGraphNode;
  const nodes = nodesByDocument([
    node({ id: 'capability:checkout', title: 'Checkout', display: '결제', agentSlug: 'capabilities/checkout' }),
    node({ id: 'domain:orders', title: 'Orders', hasOwnDocument: false, evidenceIds: ['capabilities/checkout'] }),
  ]);

  it('finds a counted document under the id and the name the map shows', () => {
    expect([...nodes]).toEqual([['capabilities/checkout', { id: 'capability:checkout', name: '결제' }]]);
  });

  it('puts each mark on the node the map draws, and leaves one the map does not hold', () => {
    const marks = [
      { conceptId: 'capabilities/checkout', count: 9, rank: 1 as const, stepFrom: 12 },
      { conceptId: 'capabilities/gone', count: 2, rank: 2 as const },
    ];
    expect(marksOnMap(marks, nodes)).toEqual([{ ...marks[0], conceptId: 'capability:checkout' }, marks[1]]);
    expect(marksOnMap(null, nodes)).toBeNull();
  });
});
