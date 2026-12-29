import { describe, expect, it } from 'vitest';
import type { Recheck, RecheckRow } from './recheck';
import { NAMED_GROUP_LIMIT, canMarkStillTrue, changeGroupKey, changesBehind, isTidyCause, rowStand, triageRecheck, withReturned, type RecheckCauseInfo } from './recheck-triage';

const sha = (n: number) => n.toString(16).padStart(40, '0');
const stale = (name: string, commit: string | null, extra: Partial<RecheckRow> = {}): RecheckRow =>
  ({ reason: 'stale', nodeId: `capability:${name}`, docSlug: `capabilities/${name}`, name, path: `src/${name}.ts`, pathGone: false, commit, changedAt: '2026-12-16T00:00:00Z', ...extra });

function recheckOf(rows: RecheckRow[]): Recheck {
  const reasons = [...new Set(rows.map((row) => row.reason))];
  return { groups: reasons.map((reason) => ({ reason, rows: rows.filter((row) => row.reason === reason) })), total: rows.length };
}

/** Rows whose changes all only tidied. */
const tidied = (rows: readonly RecheckRow[]) => new Map(rows.map((row) => [rowStand(row), { onlyTidied: true, untidy: null }]));
const standsOf = (rows: readonly RecheckRow[]) => new Set(rows.map(rowStand));

const cause = (subject: string, day = 14): RecheckCauseInfo => ({ subject, committedAt: `2026-12-${day}T00:00:00Z` });

describe("Recheck's tiers", () => {
  it('splits by the type of the change behind each concept, a person first, each concept once, adding up to the tab count', () => {
    const causes = new Map([
      [sha(1), cause('Merge #4600: style(rust): format the edition-2024 crates')],
      [sha(2), cause('feat(vault): compute only what a save changed (#4643)', 16)],
      [sha(3), cause('refactor(search): move ranking to Rust', 15)],
      [sha(4), cause('Bump the bundler')],
      [sha(5), cause('refactor!: drop the old index')],
      [sha(6), cause('Revert "docs: tidy"')],
    ]);
    const rows = [
      ...['a', 'b', 'c'].map((name) => stale(name, sha(1))),
      stale('d', sha(2)),
      stale('e', sha(3)),
      stale('f', sha(4)),
      stale('g', sha(5)),
      stale('h', sha(6)),
      stale('i', null),
      stale('j', sha(9)),
      stale('k', null, { pathGone: true }),
      { ...stale('a', null), reason: 'unverifiable' as const },
    ];
    const triage = triageRecheck(recheckOf(rows), causes, 'en', { behind: tidied(rows) });
    expect(triage.tidy.groups.map((group) => [group.title, group.type, group.rows.map((row) => row.name)])).toEqual([
      ['format the edition-2024 crates', 'style', ['b', 'c']],
      ['move ranking to Rust', 'refactor', ['e']],
    ]);
    expect(triage.first.groups.map((group) => [group.kind, group.rows.map((row) => row.name)])).toEqual([
      ['reason', ['a']],
      ['gone', ['k']],
      ['change', ['d']],
      ['change', ['f']],
      ['change', ['g']],
      ['change', ['h']],
      ['other', ['i', 'j']],
    ]);
    const names = [...triage.first.groups, ...triage.tidy.groups].flatMap((group) => group.rows.map((row) => row.name));
    expect(new Set(names).size).toBe(names.length);
    expect(triage.total).toBe(names.length);
    expect(triage.total).toBe(triage.first.count + triage.tidy.count);
  });

  it('lists a row the reading lacks among its own reason, once', () => {
    const held = { ...stale('b', null), reason: 'changed-since-review' as const };
    const recheck = recheckOf([stale('a', sha(1))]);
    const listed = withReturned(recheck, [held, stale('a', sha(1))]);
    expect(listed.total).toBe(2);
    expect(listed.groups.map(({ reason, rows }) => [reason, rows.map(({ name }) => name)])).toEqual([['stale', ['a']], ['changed-since-review', ['b']]]);
    expect(withReturned(listed, [held])).toBe(listed);
  });

  it('names at most seven groups a tier and puts the rest under Other changes, largest and newest first', () => {
    const causes = new Map(Array.from({ length: 10 }, (_, index) => [sha(index + 1), cause(`chore: step ${index + 1}`, 10 + index)] as const));
    const rows = Array.from({ length: 10 }, (_, index) => Array.from({ length: index === 0 ? 3 : 1 }, (__, copy) => stale(`c${index}-${copy}`, sha(index + 1)))).flat();
    const triage = triageRecheck(recheckOf(rows), causes, 'en', { behind: tidied(rows) });
    const named = triage.tidy.groups.filter((group) => group.kind === 'change');
    expect(named).toHaveLength(NAMED_GROUP_LIMIT);
    expect(named.map((group) => group.title)).toEqual(['step 1', 'step 10', 'step 9', 'step 8', 'step 7', 'step 6', 'step 5']);
    expect(triage.tidy.groups.at(-1)).toMatchObject({ kind: 'other', changes: 3 });
    expect(triage.tidy.count).toBe(12);
  });

  it('leaves out concepts settled while the walk catches up, and the nightly check’s own groups', () => {
    const causes = new Map([[sha(1), cause('style: format')]]);
    const [a, b] = [stale('a', sha(1)), stale('b', sha(1))];
    const recheck = recheckOf([a, b, { ...stale('c', null), reason: 'names-gone' }]);
    const triage = triageRecheck(recheck, causes, 'en', { behind: tidied([a, b]), hidden: standsOf([a]) });
    expect(triage.tidy.groups[0].rows.map((row) => row.name)).toEqual(['b']);
    expect(triage.total).toBe(1);
  });

  it('moves no group while its rows are settled, and keeps the place of one with none left', () => {
    const causes = new Map([[sha(1), cause('style: format', 10)], [sha(2), cause('style: sort', 12)], [sha(3), cause('fix: save', 14)]]);
    const rows = [...['a', 'b', 'c'].map((name) => stale(name, sha(1))), ...['d', 'e'].map((name) => stale(name, sha(2))), stale('f', sha(3))];
    const groupsAfter = (settled: string[], commit: string, listed = rows) => {
      const { first, tidy } = triageRecheck(recheckOf(listed), causes, 'en', {
        behind: tidied(rows), hidden: standsOf(rows.filter((row) => settled.includes(row.name))), settledIn: new Map([[changeGroupKey(commit === sha(3) ? 'first' : 'tidy', commit), settled.length]]),
      });
      return [first, tidy].map(({ groups }) => groups.map((group) => [group.title, group.rows.length]));
    };
    expect(groupsAfter(['a', 'b'], sha(1))).toEqual([[['save', 1]], [['format', 1], ['sort', 2]]]);
    expect(groupsAfter(['a', 'b', 'c'], sha(1))).toEqual([[['save', 1]], [['format', 0], ['sort', 2]]]);
    expect(groupsAfter(['a', 'b', 'c'], sha(1), rows.slice(3)), 'once the list was read again').toEqual([[['save', 1]], [['format', 0], ['sort', 2]]]);
    expect(groupsAfter(['f'], sha(3))).toEqual([[['save', 0]], [['format', 3], ['sort', 2]]]);
  });

  it('reads a tidy-up only from a type that says so, never from a breaking mark or a revert', () => {
    expect(isTidyCause(cause('style: format'), sha(1))).toBe(true);
    expect(isTidyCause(cause('Merge #1: Refactor(map): split'), sha(1))).toBe(true);
    expect(isTidyCause(cause('refactor!: drop'), sha(1))).toBe(false);
    expect(isTidyCause(cause('fix: keep it'), sha(1))).toBe(false);
    expect(isTidyCause(cause('tidy the map'), sha(1))).toBe(false);
    expect(isTidyCause(undefined, sha(1))).toBe(false);
  });

  it('puts a part whose last change alone is a tidy-up in the first tier, though another stands under that change as a tidy-up', () => {
    const causes = new Map([[sha(1), cause('style: format')]]);
    const [a, b] = [stale('a', sha(1)), stale('b', sha(1))];
    const { first, tidy } = triageRecheck(recheckOf([a, b]), causes, 'en', { behind: tidied([a]) });
    expect([tidy, first].map(({ groups }) => groups.map((group) => [group.key, group.rows.map((row) => row.name)]))).toEqual([[[`tidy:${sha(1)}`, ['a']]], [[`first:${sha(1)}`, ['b']]]]);
  });

  it('groups a part by the newest change that is not a tidy-up, with the file it touched, beside the parts that change moved last', () => {
    const causes = new Map([[sha(1), cause('style: format', 16)], [sha(2), cause('feat: charge twice', 12)]]);
    const [a, b] = [stale('a', sha(1)), stale('b', sha(2))];
    const untidy = { commit: sha(2), ...cause('feat: charge twice', 12), path: 'src/card.ts' };
    const { first, tidy, changes } = triageRecheck(recheckOf([a, b]), causes, 'en', { behind: new Map([[rowStand(a), { onlyTidied: false, untidy }]]) });
    expect(tidy.count).toBe(0);
    expect(first.groups.map((group) => [group.title, group.rows.map((row) => row.name)])).toEqual([['charge twice', ['a', 'b']]]);
    expect(first.groups[0].rows.map((row) => row.behind)).toEqual([{ commit: sha(2), path: 'src/card.ts', changedAt: untidy.committedAt }, undefined]);
    expect(rowStand(first.groups[0].rows[0]), 'what a mark settles').toBe(rowStand(a));
    expect(changes.get(sha(2))?.title).toBe('charge twice');
  });

  it('reads the newest untidy change behind a part, and a tidy-up only when every change is one', () => {
    const read = (...said: (string | { subject: string; breaking?: boolean; reverts?: boolean })[]) => {
      const changes = said.map((one, at) => ({ commit: sha(at), committedAt: '2026-12-10T00:00:00Z', breaking: false, reverts: false, ...(typeof one === 'string' ? { subject: one } : one) }));
      const { onlyTidied, untidy } = changesBehind({ changes: changes.map((_, change) => ({ change, path: `src/${change}.ts` })) }, changes);
      return [onlyTidied, untidy && `${untidy.subject} in ${untidy.path}`];
    };
    expect(read('style: format', 'chore: sort')).toEqual([true, null]);
    expect(read('style: format', 'feat: charge twice', 'fix: save')).toEqual([false, 'feat: charge twice in src/1.ts']);
    expect(read('style: format', { subject: 'refactor: split', breaking: true })).toEqual([false, 'refactor: split in src/1.ts']);
    expect(read({ subject: 'chore: step back', reverts: true })).toEqual([false, 'chore: step back in src/0.ts']);
    expect(read()).toEqual([false, null]);
    expect(changesBehind({}, [])).toEqual({ onlyTidied: false, untidy: null });
    expect(changesBehind({ changes: [{ change: 3, path: 'src/a.ts' }] }, [])).toEqual({ onlyTidied: false, untidy: null });
  });

  it('offers Still true only on moved code under a document of its own', () => {
    expect(canMarkStillTrue(stale('a', sha(1)))).toBe(true);
    expect(canMarkStillTrue(stale('a', sha(1), { pathGone: true }))).toBe(false);
    expect(canMarkStillTrue(stale('a', sha(1), { docSlug: null }))).toBe(false);
    expect(canMarkStillTrue({ ...stale('a', sha(1)), reason: 'unverifiable' })).toBe(false);
  });
});
