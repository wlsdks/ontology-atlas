import type { VaultDoc } from '@/entities/docs-vault';
import type { FileAnswer } from '@/shared/lib/open-vault/evidence-protocol';
import { compareText } from '@/shared/lib/locale-text/text-order';
import { marksOf, surerOf, type ConceptMark, type MarkReason } from './concept-mark';

export type BriefingPeriod = 'day' | 'week' | 'month' | 'year' | 'custom';
export interface BriefingRange { start: string; end: string; startEpoch: number; endEpoch: number }

export function localDate(date: Date): string {
  return `${date.getFullYear().toString().padStart(4, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function parseDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00`);
  return Number.isFinite(date.getTime()) && localDate(date) === value ? date : null;
}
export function briefingRange(period: BriefingPeriod, anchor: string, from = '', to = ''): BriefingRange | null {
  const start = parseDate(period === 'custom' ? from : anchor);
  const end = parseDate(period === 'custom' ? to : anchor);
  if (!start || !end) return null;
  if (period === 'week') { start.setDate(start.getDate() - (start.getDay() + 6) % 7); end.setTime(start.getTime()); end.setDate(end.getDate() + 6); }
  if (period === 'month') { start.setDate(1); end.setMonth(end.getMonth() + 1, 0); }
  if (period === 'year') { start.setMonth(0, 1); end.setMonth(11, 31); }
  if (start > end) return null;
  const finalDate = localDate(end);
  end.setDate(end.getDate() + 1);
  return { start: localDate(start), end: finalDate, startEpoch: start.getTime() / 1000, endEpoch: end.getTime() / 1000 };
}
export function movePeriod(period: BriefingPeriod, anchor: string, direction: number): string {
  const date = parseDate(anchor);
  if (!date || period === 'custom') return anchor;
  if (period === 'month') { date.setDate(1); date.setMonth(date.getMonth() + direction); }
  else if (period === 'year') { date.setMonth(0, 1); date.setFullYear(date.getFullYear() + direction); }
  else date.setDate(date.getDate() + direction * (period === 'week' ? 7 : 1));
  return localDate(date);
}

/** The period as a person reads it ("Thursday, November 13"); the year appears only outside the current one. */
export function periodLabel(period: BriefingPeriod, range: BriefingRange, locale: string, today: string): string {
  const start = new Date(`${range.start}T00:00:00`);
  const end = new Date(`${range.end}T00:00:00`);
  const year = range.start.slice(0, 4) !== today.slice(0, 4) || range.end.slice(0, 4) !== today.slice(0, 4) ? 'numeric' : undefined;
  if (period === 'day') return new Intl.DateTimeFormat(locale, { year, month: 'long', day: 'numeric', weekday: 'long' }).format(start);
  if (period === 'month') return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long' }).format(start);
  if (period === 'year') return new Intl.DateTimeFormat(locale, { year: 'numeric' }).format(start);
  return new Intl.DateTimeFormat(locale, { year, month: 'short', day: 'numeric' }).formatRange(start, end);
}

export interface BriefingCommit { hash: string; subject: string; message?: string; messageComplete?: boolean; paths: string[] }
/** `reason` is the surest one its files have; null for a group that is no concept. */
export interface ConceptGroup { id: string; title: string; reason: MarkReason | null; paths: string[]; commits: BriefingCommit[] }

/** Each group's commits, in commit order: the commits touching any of its paths. O(commits × paths). */
function attachCommits(groups: Iterable<ConceptGroup>, commits: readonly BriefingCommit[]): void {
  const groupsByPath = new Map<string, ConceptGroup[]>();
  for (const group of groups) {
    for (const path of new Set(group.paths)) {
      const owners = groupsByPath.get(path) ?? [];
      owners.push(group);
      groupsByPath.set(path, owners);
    }
  }
  for (const commit of commits) {
    const touched = new Set<ConceptGroup>();
    for (const path of commit.paths) for (const group of groupsByPath.get(path) ?? []) touched.add(group);
    for (const group of touched) group.commits.push(commit);
  }
}

/** Every path the commits changed, once, in the order first changed. */
export function changedPaths(commits: readonly BriefingCommit[]): string[] {
  return [...new Set(commits.flatMap(commit => commit.paths))];
}

/**
 * The commits by the concepts they touched, as `answers` says of each changed path
 * (`useFileConcepts`); a path may touch more than one, and one that touches none is unmapped.
 * O(docs + commits × paths).
 */
export function groupBriefing(commits: readonly BriefingCommit[], docs: readonly VaultDoc[], locale: string, answers: ReadonlyMap<string, FileAnswer>) {
  const bySlug = new Map(docs.map(doc => [doc.slug, doc]));
  const groups = new Map<string, ConceptGroup>();
  const allPaths = changedPaths(commits);
  const marksByPath = new Map<string, ConceptMark[]>();
  let unmapped = 0;
  for (const path of allPaths) {
    const marks = marksOf(answers.get(path), 'note').filter(mark => bySlug.has(mark.id));
    if (marks.length) marksByPath.set(path, marks); else unmapped++;
    const owners: readonly { id: string; reason: MarkReason | null }[] = marks.length ? marks : [{ id: 'unmapped', reason: null }];
    for (const { id, reason } of owners) {
      const doc = bySlug.get(id);
      const display = doc?.frontmatter[`display_${locale}`];
      let group = groups.get(id);
      if (!group) { group = { id, title: typeof display === 'string' ? display : doc?.title ?? '', reason, paths: [], commits: [] }; groups.set(id, group); }
      if (reason) group.reason = surerOf(group.reason ?? undefined, reason);
      group.paths.push(path);
    }
  }
  attachCommits(groups.values(), commits);
  const emptyCommits = commits.filter(commit => !commit.paths.length);
  if (emptyCommits.length) {
    const unmappedGroup = groups.get('unmapped') ?? { id: 'unmapped', title: '', reason: null, paths: [], commits: [] };
    unmappedGroup.commits.push(...emptyCommits);
    groups.set('unmapped', unmappedGroup);
  }
  const rows = [...groups.values()].sort((a, b) => a.id === 'unmapped' ? 1 : b.id === 'unmapped' ? -1 : b.paths.length - a.paths.length || compareText(a.id, b.id));
  return { groups: rows, files: allPaths.length, mapped: allPaths.length - unmapped, unmapped, marksByPath };
}

/** Literal location buckets partition unmapped paths; they make no capability claim. */
export function groupSourceAreas(group: ConceptGroup): ConceptGroup[] {
  const buckets = new Map<string, string[]>();
  for (const path of group.paths) {
    const parts = path.split('/');
    const area = parts.length === 1 ? '.' : parts[0] === 'src' && parts.length >= 4 ? parts.slice(0, 3).join('/') : parts[0];
    const paths = buckets.get(area) ?? [];
    paths.push(path); buckets.set(area, paths);
  }
  const areas = [...buckets].map(([id, paths]): ConceptGroup => ({ id, title: id, reason: null, paths, commits: [] }));
  attachCommits(areas, group.commits);
  return areas.sort((a, b) => b.paths.length - a.paths.length || compareText(a.id, b.id));
}
