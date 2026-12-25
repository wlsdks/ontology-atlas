import type { BriefingCommit } from '@/shared/lib/git/tauri-change-briefing';
import { compareText } from '@/shared/lib/locale-text/text-order';
import { localDate } from './briefing-model';

const MERGE_PREFIX = /^Merge #(\d+)(?: #\d+)*:\s*/i;
const HOSTED_MERGE = /^Merge pull request #(\d+) from \S+/i;
const TRAILING_PR = /\(#(\d+)\)\s*$/;
const CONVENTIONAL_HEAD = /^([\p{L}\p{N}_-]+)(?:\(([^()]*)\))?(!)?:/u;
const NAMED_GROUP_LIMIT = 7;
const KINDS_NAMED = 5;
const NOTABLE_LIMIT = 3;
const SIZE_FLOOR_FILES = 30;
const SIZE_MEDIAN_FACTOR = 3;

export interface DigestChange {
  commit: BriefingCommit;
  number: number | null;
  files: number;
  concepts: string[];
  /** A file of it could not be looked for on the map, so that no concept is named says nothing. */
  notLookedAt: boolean;
  /** It changed a concept's own document, so the map changed with it. */
  editsDocuments: boolean;
  type: string | null;
}

export interface WorkKind { type: string; count: number }
export interface WorkKinds { kinds: WorkKind[]; other: number }

export type DigestGroupKind = 'label' | 'directory' | 'other';
export interface DigestGroup {
  key: string;
  kind: DigestGroupKind;
  /** The label or top-level directory as written; '' for the other group, '.' for repository root files. */
  name: string;
  changes: DigestChange[];
  concepts: string[];
}

export type NotableReason = { kind: 'revert' } | { kind: 'breaking' } | { kind: 'reach'; count: number } | { kind: 'size'; count: number };
export interface NotableChange { change: DigestChange; reason: NotableReason }

/**
 * The changes that touched each concept, busiest concept first; of the rest, those that
 * edited concept documents, those with a file not looked for, and those no concept cites. Each list
 * newest first.
 */
export interface MapReach { concepts: { id: string; changes: DigestChange[] }[]; documents: DigestChange[]; notLookedAt: DigestChange[]; offMap: DigestChange[] }

export interface ChangeDigest {
  changes: number;
  reach: MapReach;
  files: number;
  grouping: 'label' | 'directory';
  groups: DigestGroup[];
  notable: NotableChange[];
  kinds: WorkKinds | null;
}

/**
 * The title without its merge wrapper, which only records how the change arrived. A hosted merge
 * titles itself with the branch, so its own title is the first body line.
 */
function ownTitle(subject: string, message?: string) {
  if (HOSTED_MERGE.test(subject)) {
    const body = message?.split('\n').map(line => line.trim()).find(line => line && line !== subject);
    return body ?? subject;
  }
  return subject.replace(MERGE_PREFIX, '');
}

export function changeTitle(subject: string, message?: string) {
  return ownTitle(subject, message).replace(TRAILING_PR, '').trim() || subject;
}

export function titleWithoutHead(subject: string, message?: string) {
  const title = changeTitle(subject, message);
  return title.replace(CONVENTIONAL_HEAD, '').trim() || title;
}

const BODY_LINES = 3;
const TRAILER = /^[\w-]+: \S/;
/** The first lines an author wrote under the title; echoes of the title and trailers are not prose. */
export function changeBody(subject: string, message?: string): string[] {
  if (!message) return [];
  const title = changeTitle(subject, message);
  const lines = message.split('\n').map(line => line.trim());
  const prose = lines.filter(line => line && line !== subject && !line.includes(title) && !TRAILER.test(line) && !/^#\d+\s/.test(line));
  return prose.slice(0, BODY_LINES);
}

/** Top-level directories of a change with their file counts, most files first. O(paths). */
export function directoryCounts(paths: readonly string[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const path of new Set(paths)) {
    const slash = path.indexOf('/');
    const directory = slash < 0 ? '.' : path.slice(0, slash);
    counts.set(directory, (counts.get(directory) ?? 0) + 1);
  }
  return [...counts].sort((x, y) => y[1] - x[1] || compareText(x[0], y[0]));
}

export function pullRequestNumber(subject: string): number | null {
  const found = MERGE_PREFIX.exec(subject) ?? HOSTED_MERGE.exec(subject) ?? TRAILING_PR.exec(subject);
  return found ? Number(found[1]) : null;
}

export function titleLabel(subject: string, message?: string): string | null {
  const label = CONVENTIONAL_HEAD.exec(ownTitle(subject, message))?.[2]?.trim().toLowerCase();
  return label || null;
}

export function commitType(subject: string, message?: string): string | null {
  return CONVENTIONAL_HEAD.exec(ownTitle(subject, message))?.[1] ?? null;
}

/** Counts commit types as written, ties by name; null when under half the changes carry one. O(changes + types log types). */
export function workKinds(changes: readonly Pick<DigestChange, 'type'>[]): WorkKinds | null {
  const counts = new Map<string, number>();
  for (const { type } of changes) if (type) counts.set(type, (counts.get(type) ?? 0) + 1);
  let typed = 0;
  for (const count of counts.values()) typed += count;
  if (!typed || typed * 2 < changes.length) return null;
  const kinds = [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, KINDS_NAMED).map(([type, count]) => ({ type, count }));
  return { kinds, other: changes.length - kinds.reduce((sum, kind) => sum + kind.count, 0) };
}

/** How many of `changes` fall under each named kind, with the remainder last. O(changes). */
export function kindCounts(changes: readonly Pick<DigestChange, 'type'>[], kinds: WorkKinds): number[] {
  const index = new Map(kinds.kinds.map((kind, position) => [kind.type, position]));
  const counts = Array.from({ length: kinds.kinds.length + 1 }, () => 0);
  for (const { type } of changes) counts[(type !== null ? index.get(type) : undefined) ?? kinds.kinds.length] += 1;
  return counts;
}

export function isRevert(commit: BriefingCommit) {
  return /^revert\b/i.test(ownTitle(commit.subject, commit.message)) || Boolean(commit.message?.includes('This reverts commit'));
}

export function isMarkedBreaking(commit: BriefingCommit) {
  return CONVENTIONAL_HEAD.exec(ownTitle(commit.subject, commit.message))?.[3] === '!' || Boolean(commit.message?.match(/BREAKING[ -]CHANGE/));
}

/** The top-level directory holding most of a change's files; ties go to the name that sorts first. */
export function mainDirectory(paths: readonly string[]): string | null {
  const counts = new Map<string, number>();
  for (const path of paths) {
    const slash = path.indexOf('/');
    const directory = slash < 0 ? '.' : path.slice(0, slash);
    counts.set(directory, (counts.get(directory) ?? 0) + 1);
  }
  let best: [string, number] | null = null;
  for (const entry of counts) if (!best || entry[1] > best[1] || (entry[1] === best[1] && entry[0] < best[0])) best = entry;
  return best?.[0] ?? null;
}

function median(values: number[]) {
  if (!values.length) return 0;
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function newestFirst(changes: readonly DigestChange[]) {
  const time = (change: DigestChange) => Date.parse(change.commit.committedAt) || 0;
  return changes.map((change, index) => ({ change, index })).sort((a, b) => time(b.change) - time(a.change) || a.index - b.index).map(entry => entry.change);
}

function conceptCounts(changes: readonly DigestChange[]) {
  const counts = new Map<string, number>();
  for (const change of changes) for (const concept of change.concepts) counts.set(concept, (counts.get(concept) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || compareText(a[0], b[0]));
}

function rankedConcepts(changes: readonly DigestChange[]) {
  return conceptCounts(changes).map(([concept]) => concept);
}

/** O(changes × concepts + concepts log concepts). */
export function mapReach(changes: readonly DigestChange[]): MapReach {
  const newest = newestFirst(changes);
  const rest = newest.filter(change => change.concepts.length === 0);
  const unedited = rest.filter(change => !change.editsDocuments);
  const members = new Map<string, DigestChange[]>();
  for (const change of newest) {
    for (const concept of change.concepts) {
      const list = members.get(concept);
      if (list) list.push(change);
      else members.set(concept, [change]);
    }
  }
  return {
    concepts: conceptCounts(changes).map(([id]) => ({ id, changes: members.get(id) ?? [] })),
    documents: rest.filter(change => change.editsDocuments),
    notLookedAt: unedited.filter(change => change.notLookedAt),
    offMap: unedited.filter(change => !change.notLookedAt),
  };
}

function pickNotable(changes: readonly DigestChange[]): NotableChange[] {
  const picked: NotableChange[] = [];
  const taken = new Set<DigestChange>();
  const take = (candidates: DigestChange[], reason: (change: DigestChange) => NotableReason) => {
    for (const change of candidates) {
      if (picked.length === NOTABLE_LIMIT) return;
      if (taken.has(change)) continue;
      taken.add(change);
      picked.push({ change, reason: reason(change) });
    }
  };
  const newest = newestFirst(changes);
  const sizeFloor = Math.max(SIZE_FLOOR_FILES, SIZE_MEDIAN_FACTOR * median(changes.map(change => change.files)));
  const byMost = (count: (change: DigestChange) => number) => (a: DigestChange, b: DigestChange) => count(b) - count(a);
  take(newest.filter(change => isRevert(change.commit)), () => ({ kind: 'revert' }));
  take(newest.filter(change => isMarkedBreaking(change.commit)), () => ({ kind: 'breaking' }));
  take(newest.filter(change => change.concepts.length >= 2).sort(byMost(change => change.concepts.length)), change => ({ kind: 'reach', count: change.concepts.length }));
  take(newest.filter(change => change.files >= sizeFloor).sort(byMost(change => change.files)), change => ({ kind: 'size', count: change.files }));
  return picked;
}

/**
 * Groups by the label in each title, or by top-level directory when under half the titles carry one;
 * the seven largest are named and the rest join one last group. O(changes × paths + groups log groups).
 */
export function buildChangeDigest(commits: readonly BriefingCommit[], conceptsByPath: ReadonlyMap<string, readonly string[]>, conceptDocuments: ReadonlySet<string> = new Set(), isLookedAt: (path: string) => boolean = () => true, isHistoryCut = false): ChangeDigest {
  const changes: DigestChange[] = commits.map(commit => ({
    commit,
    number: pullRequestNumber(commit.subject),
    files: new Set(commit.paths).size,
    concepts: [...new Set(commit.paths.flatMap(path => conceptsByPath.get(path) ?? []))],
    /* The read leaves out the files of the commit a shallow clone cannot compare. */
    notLookedAt: !commit.paths.every(isLookedAt) || (isHistoryCut && commit.paths.length === 0),
    editsDocuments: commit.paths.some(path => conceptDocuments.has(path)),
    type: commitType(commit.subject, commit.message),
  }));
  const labels = changes.map(change => titleLabel(change.commit.subject, change.commit.message));
  const labelled = labels.filter(Boolean).length;
  const grouping = labelled > 0 && labelled * 2 >= changes.length ? 'label' : 'directory';
  const names = grouping === 'label' ? labels : changes.map(change => mainDirectory(change.commit.paths));
  const buckets = new Map<string, DigestChange[]>();
  const unnamed: DigestChange[] = [];
  changes.forEach((change, index) => {
    const name = names[index];
    if (!name) { unnamed.push(change); return; }
    const bucket = buckets.get(name) ?? [];
    bucket.push(change);
    buckets.set(name, bucket);
  });
  const ranked = [...buckets].sort((a, b) => b[1].length - a[1].length || compareText(a[0], b[0]));
  const named = ranked.slice(0, NAMED_GROUP_LIMIT);
  const rest = [...ranked.slice(NAMED_GROUP_LIMIT).flatMap(([, bucket]) => bucket), ...unnamed];
  const group = (kind: DigestGroupKind, name: string, members: DigestChange[]): DigestGroup => {
    const ordered = newestFirst(members);
    return { key: `${kind}:${name}`, kind, name, changes: ordered, concepts: rankedConcepts(ordered) };
  };
  const groups = named.map(([name, members]) => group(grouping, name, members));
  if (rest.length) groups.push(group('other', '', rest));
  return {
    changes: changes.length,
    reach: mapReach(changes),
    files: new Set(commits.flatMap(commit => commit.paths)).size,
    grouping,
    groups,
    notable: pickNotable(changes),
    kinds: workKinds(changes),
  };
}

export function latestChangeDay(commits: readonly BriefingCommit[]): string | null {
  let newest = Number.NEGATIVE_INFINITY;
  for (const commit of commits) newest = Math.max(newest, Date.parse(commit.committedAt) || Number.NEGATIVE_INFINITY);
  return Number.isFinite(newest) ? localDate(new Date(newest)) : null;
}
