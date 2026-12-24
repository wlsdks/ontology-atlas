import { describe, expect, it } from 'vitest';
import type { VaultDoc } from '@/entities/docs-vault';
import type { FileAnswer, FileReason } from '@/shared/lib/open-vault/evidence-protocol';
import { briefingRange, changedPaths, groupBriefing, groupSourceAreas, localDate, movePeriod, periodLabel } from './briefing-model';

describe('calendar source briefing', () => {
  it('uses Monday weeks, leap months and year boundaries', () => {
    expect(briefingRange('week', '2026-01-01')).toMatchObject({ start: '2025-12-29', end: '2026-01-04' });
    expect(briefingRange('month', '2024-02-20')).toMatchObject({ start: '2024-02-01', end: '2024-02-29' });
    expect(briefingRange('year', '2024-02-29')).toMatchObject({ start: '2024-01-01', end: '2024-12-31' });
    expect(movePeriod('month', '2026-01-31', 1)).toBe('2026-02-01');
    expect(movePeriod('year', '2024-02-29', 1)).toBe('2025-01-01');
    expect(movePeriod('week', '2026-01-01', -1)).toBe('2025-12-25');
  });
  it('includes the entire final local day and excludes the following midnight', () => {
    for (const day of ['2026-03-08', '2026-11-01', '2026-12-31']) {
      const range = briefingRange('custom', day, day, day)!;
      const next = new Date(`${day}T00:00:00`); next.setDate(next.getDate() + 1);
      expect(range.startEpoch).toBe(new Date(`${day}T00:00:00`).getTime() / 1000);
      expect(range.endEpoch).toBe(next.getTime() / 1000);
      expect(localDate(new Date(range.endEpoch * 1000 - 1))).toBe(day);
    }
  });
  it('uses twenty-three and twenty-five hour local days across daylight saving changes', () => {
    const previous = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      const spring = briefingRange('custom', '2026-03-08', '2026-03-08', '2026-03-08')!;
      const autumn = briefingRange('custom', '2026-11-01', '2026-11-01', '2026-11-01')!;
      expect(spring.startEpoch).toBe(Date.UTC(2026, 2, 8, 5) / 1000);
      expect(spring.endEpoch - spring.startEpoch).toBe(23 * 3600);
      expect(autumn.startEpoch).toBe(Date.UTC(2026, 10, 1, 4) / 1000);
      expect(autumn.endEpoch - autumn.startEpoch).toBe(25 * 3600);
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });
  it.each([['2026-02-29', '2026-03-01'], ['2026-04-31', '2026-05-01'], ['', '2026-01-01'], ['2026-04-10', '2026-04-01']])('refuses invalid or reversed dates %s to %s', (from, to) => {
    expect(briefingRange('custom', from, from, to)).toBeNull();
  });
  it.each([
    ['day', '2026-11-13', 'Friday, November 13'],
    ['day', '2024-02-20', 'Tuesday, February 20, 2024'],
    ['week', '2026-11-13', 'Nov 9 – 15'],
    ['month', '2026-11-13', 'November 2026'],
    ['year', '2026-11-13', '2026'],
  ] as const)('reads a %s period around %s as a person says it', (period, anchor, label) => {
    expect(periodLabel(period, briefingRange(period, anchor)!, 'en', '2026-11-14').replace(/\s+/g, ' ')).toBe(label);
  });
});

function doc(slug: string): VaultDoc {
  return { slug, title: slug, frontmatter: { kind: 'capability', display_ko: '검색' } } as unknown as VaultDoc;
}
const touching = (...marks: [string, FileReason['kind']][]): FileAnswer => ({
  kind: 'touches', marks: marks.map(([note, kind]) => ({ concept: note, note, reason: kind === 'near' ? { kind, folder: 'src' } : { kind } })),
});
describe('concept evidence grouping', () => {
  const docs = [doc('capabilities/search'), doc('capabilities/browse')];
  const answers = new Map([
    ['src/search.ts', touching(['capabilities/search', 'path'])],
    ['src/shared/query.ts', touching(['capabilities/search', 'path'], ['capabilities/browse', 'path'])],
    ['src/near.ts', touching(['capabilities/browse', 'near'])],
    ['src/named.ts', touching(['capabilities/browse', 'text'])],
    ['docs/map/capabilities/search.md', touching(['capabilities/search', 'document'])],
  ]);
  /** The answers, with no concept for each other file. */
  const withNone = (commits: { paths: string[] }[]) => new Map<string, FileAnswer>([...commits.flatMap(({ paths }) => paths).map(path => [path, { kind: 'no-concept' }] as const), ...answers]);
  it('groups a file by the concepts that cite it by path, never by a text, a folder nearby or a document of its own', () => {
    const paths = [...answers.keys()];
    const result = groupBriefing([{ hash: 'a', subject: '', paths }], docs, 'en', answers);
    expect(result.groups.map(({ id, paths: held }) => [id, held])).toEqual([
      ['capabilities/search', ['src/search.ts', 'src/shared/query.ts']],
      ['capabilities/browse', ['src/shared/query.ts']],
      ['unmapped', ['src/near.ts', 'src/named.ts', 'docs/map/capabilities/search.md']],
    ]);
  });
  it('preserves multiple memberships, deleted paths, Hangul and unmapped files without additive totals', () => {
    const commits = [{ hash: 'one', subject: 'claim: everything is safe', paths: ['src/search.ts', 'src/shared/query.ts', 'src/sharedly/no.ts', '한글/삭제.ts'] }, { hash: 'two', subject: 'revert', paths: ['src/shared/query.ts'] }];
    const result = groupBriefing(commits, docs, 'ko', withNone(commits));
    expect(result).toMatchObject({ files: 4, mapped: 2, unmapped: 2 });
    expect(result.groups.find(group => group.id === 'capabilities/search')).toMatchObject({ title: '검색', paths: ['src/search.ts', 'src/shared/query.ts'] });
    expect(result.groups.find(group => group.id === 'capabilities/browse')?.commits).toHaveLength(2);
    expect(result.groups.find(group => group.id === 'unmapped')?.paths).toEqual(['src/sharedly/no.ts', '한글/삭제.ts']);
    expect(result.groups[0].commits[0].subject).toBe(commits[0].subject);
  });
  it('asks once about a path several commits changed, in the order first changed', () => {
    expect(changedPaths([{ hash: 'a', subject: '', paths: ['b.ts', 'a.ts'] }, { hash: 'b', subject: '', paths: ['a.ts', 'c.ts'] }])).toEqual(['b.ts', 'a.ts', 'c.ts']);
  });
  it('keeps all evidence when no concept cites a path, including duplicate paths', () => {
    expect(groupBriefing([], docs, 'en', answers).files).toBe(0);
    const result = groupBriefing([{ hash: 'x', subject: '', paths: ['gone.ts', 'gone.ts'] }], [], 'en', new Map());
    expect(result.groups).toMatchObject([{ id: 'unmapped', paths: ['gone.ts'] }]);
  });
  it('keeps the files that were not looked for apart from those no concept cites', () => {
    const paths = ['src/search.ts', 'src/none.ts', 'src/two.ts', 'src/unanswered.ts'];
    const said = new Map<string, FileAnswer>([...answers, ['src/none.ts', { kind: 'no-concept' }], ['src/two.ts', { kind: 'not-looked-at', why: 'several-folders' }]]);
    const result = groupBriefing([{ hash: 'a', subject: '', paths }], docs, 'en', said);
    expect(result).toMatchObject({ files: 4, mapped: 1, unmapped: 1, notLookedAt: 2 });
    expect(result.groups.map(({ id, paths: held }) => [id, held])).toEqual([
      ['capabilities/search', ['src/search.ts']],
      ['not-looked-at', ['src/two.ts', 'src/unanswered.ts']],
      ['unmapped', ['src/none.ts']],
    ]);
  });
  it('keeps a commit with no changed paths inspectable', () => {
    const result = groupBriefing([{ hash: 'empty', subject: 'empty integration commit', paths: [] }], docs, 'en', new Map());
    expect(result.groups).toMatchObject([{ id: 'unmapped', commits: [{ hash: 'empty' }] }]);
  });
  it('partitions unmapped paths into literal source areas without losing evidence', () => {
    const paths = ['README.md', '한글.md', 'src/widgets/map/draw.ts', 'src/widgets/map/input.ts', 'src/short.ts', 'mcp/src/tools/read.mjs', '한글/경로.ts'];
    const commits = [{ hash: 'a', subject: 'unverified', paths }];
    const areas = groupSourceAreas({ id: 'unmapped', title: '', paths, commits });
    expect(areas.flatMap(area => area.paths).sort()).toEqual([...paths].sort());
    expect(areas.find(area => area.id === 'src/widgets/map')?.paths).toHaveLength(2);
    expect(areas.find(area => area.id === '.')?.paths).toEqual(['README.md', '한글.md']);
    expect(areas.every(area => area.commits.length === 1)).toBe(true);
  });
  it('groups a two-thousand-commit read without counting a shared file repeatedly', () => {
    const commits = Array.from({ length: 2000 }, (_, index) => ({ hash: String(index), subject: 'change', paths: ['src/search.ts', `unmapped/${index}.ts`] }));
    const result = groupBriefing(commits, docs, 'en', withNone(commits));
    expect(result).toMatchObject({ files: 2001, mapped: 1, unmapped: 2000 });
    expect(result.groups.find(group => group.id === 'capabilities/search')?.commits).toHaveLength(2000);
  });
});
