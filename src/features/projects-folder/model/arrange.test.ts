import { describe, expect, it } from 'vitest';

import type { Found, Project, Worked } from '@/shared/contract/projects-folder';

import { arrange, matching } from './arrange';

const NOW = Date.parse('2026-12-25T00:00:00Z');
const daysAgo = (days: number): Worked => ({ kind: 'at', at: new Date(NOW - days * 86_400_000).toISOString() });

function project(place: string, worked: Worked = { kind: 'unknown' }, more: Partial<Project> = {}, copyOf: string | null = null): Project {
  const at = place.lastIndexOf('/');
  return {
    name: place.slice(at + 1), path: `/dev/${place}`, above: at < 0 ? '' : place.slice(0, at),
    hasGit: true, worktrees: 0, isHere: true, isTicked: false,
    facts: { kind: 'read', language: 'Go', worked, hasMap: false, copyOf }, ...more,
  };
}
const found = (projects: Project[], stage: Found['stage'] = { kind: 'done', ended: 'whole' }): Found => ({ projects, stage, looked: 1, refused: 0, slow: 0, isDeeper: false });
const names = (projects: readonly Project[]) => projects.map(({ name }) => name);

function sorted(projects: Project[]) {
  const arranged = arrange(found(projects), NOW, false, 'en');
  if (arranged.kind !== 'sorted') throw new Error('the list is still flat');
  return arranged;
}

describe('the order of the list', () => {
  it('puts what was worked on in the last month first, latest first, and what has no date under older', () => {
    const { recent, older, fetched } = sorted([
      project('undated-b'), project('undated-a'), project('old', daysAgo(31)), project('edge', daysAgo(30)), project('now', daysAgo(0)), project('cloned', { kind: 'only-fetched' }),
    ]);
    expect(recent.map((row) => row.kind === 'project' && row.project.name)).toEqual(['now', 'edge']);
    expect(names(older)).toEqual(['old', 'undated-a', 'undated-b']);
    expect(names(fetched)).toEqual(['cloned']);
  });

  it('puts a copy where its own date says, as a head that says "older" would be false over it', () => {
    const { recent, older } = sorted([project('shop', daysAgo(2)), project('backup/shop', daysAgo(1), {}, '/dev/shop'), project('far/shop', daysAgo(44), {}, '/dev/shop')]);
    expect(recent).toHaveLength(2);
    expect(older.map(({ above }) => above)).toEqual(['far']);
  });

  it('makes one row of eight in one folder where three were worked on lately, and not of seven or of two', () => {
    const inFolder = (folder: string, count: number, lately: number) => Array.from({ length: count }, (_, at) => project(`${folder}/s${at}`, at < lately ? daysAgo(at) : daysAgo(90)));
    const { recent, older } = sorted([...inFolder('many', 8, 3), ...inFolder('few', 7, 3), ...inFolder('quiet', 8, 2)]);
    expect(recent.flatMap((row) => (row.kind === 'folder' ? [[row.above, row.projects.length]] : []))).toEqual([['many', 8]]);
    expect(older.some(({ above }) => above === 'many')).toBe(false);
    expect(older).toHaveLength(4 + 6);
  });

  it('stays as it was found while it is read, and for good once the person touched it', () => {
    const projects = [project('b', daysAgo(9)), project('a', daysAgo(1))];
    for (const [stage, isHeld] of [[{ kind: 'names' }, false], [{ kind: 'done', ended: 'whole' }, true]] as const) {
      expect(arrange(found(projects, stage), NOW, isHeld, 'en')).toEqual({ kind: 'flat', projects });
    }
  });
});

describe('the search', () => {
  const projects = [project('clients/bistro', daysAgo(3)), project('blog', daysAgo(1)), project('메모', daysAgo(2))];

  it('finds a word in the name, the folder or the language, and every word given', () => {
    expect(names(matching(projects, 'GO', 'en'))).toEqual(['blog', '메모', 'bistro']);
    expect(names(matching(projects, 'client go', 'en'))).toEqual(['bistro']);
    expect(matching(projects, 'client java', 'en')).toEqual([]);
  });

  it('finds a Korean name written in parts, as macOS keeps it', () => {
    expect(names(matching([project('메모'.normalize('NFD'))], '메모', 'ko'))).toHaveLength(1);
  });
});
