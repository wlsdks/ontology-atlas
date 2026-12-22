import type { BriefingCommit } from '@/shared/lib/git/tauri-change-briefing';
import { compareText, nameOrder } from '@/shared/lib/locale-text/text-order';
import { commitType, isMarkedBreaking, isRevert, titleWithoutHead } from './change-digest';
import { MAP_CHECK_REASONS, type Recheck, type RecheckReason, type RecheckRow } from './recheck';

/**
 * Recheck's two tiers (`docs/specs/2026-12-17-recheck-page.md`): what to look at first, and the
 * concepts whose code only changed in commits that say they tidied it. Inside a tier, one group per
 * change that last moved the concepts' cited files.
 */

/** Commit types that say a change only tidied code; any other type, or none, is looked at first. */
export const TIDY_TYPES: ReadonlySet<string> = new Set(['style', 'refactor', 'test', 'docs', 'chore', 'build', 'ci']);
/** Groups a tier names; the rest join Other changes, as the digest's groups do. */
export const NAMED_GROUP_LIMIT = 7;

export interface RecheckCauseInfo {
  subject: string;
  committedAt: string;
}

/** A person's or a reader's reason, a file that is gone, one change, or the rest of a tier. */
export type TriageGroupKind = 'reason' | 'gone' | 'change' | 'other';

/** The change that last moved a row's cited file, as its group and its details name it. */
export interface TriageChange {
  commit: string;
  /** The change's title without its type, label or merge wrapper. */
  title: string;
  /** The commit's type as written, lower case; null when it has none. */
  type: string | null;
  committedAt: string;
}

export interface TriageGroup extends Partial<TriageChange> {
  /** `reason:<reason>`, `gone`, the commit's name, or `other:<tier>`. */
  key: string;
  kind: TriageGroupKind;
  reason?: RecheckReason;
  /** How many changes an Other group holds. */
  changes?: number;
  rows: RecheckRow[];
}

export type TierName = 'first' | 'tidy';

export interface TriageTier {
  tier: TierName;
  count: number;
  groups: TriageGroup[];
}

export interface RecheckTriage {
  first: TriageTier;
  tidy: TriageTier;
  /** The known change behind each listed row, by its commit, whichever group the row stands in. */
  changes: ReadonlyMap<string, TriageChange>;
  /** Distinct concepts in both tiers; the tab's count. */
  total: number;
}

/** The order a concept listed for several reasons is placed by: its strongest one. */
const PLACING_ORDER: readonly RecheckReason[] = ['raised', 'changed-since-review', 'unverifiable', 'stale'];

export const rowKey = (row: Pick<RecheckRow, 'nodeId' | 'docSlug'>) => row.nodeId ?? `doc:${row.docSlug}`;

type RowOrder = (a: RecheckRow, b: RecheckRow) => number;

function causeCommit(commit: string, cause: RecheckCauseInfo): BriefingCommit {
  return { hash: commit, subject: cause.subject, committedAt: cause.committedAt, paths: [] };
}

/** Whether the change named by `cause` says it only tidied code: a tidy-up type, not marked breaking, not a revert. */
export function isTidyCause(cause: RecheckCauseInfo | undefined, commit: string): boolean {
  if (!cause) return false;
  const type = commitType(cause.subject)?.toLowerCase();
  const read = causeCommit(commit, cause);
  return Boolean(type && TIDY_TYPES.has(type)) && !isMarkedBreaking(read) && !isRevert(read);
}

/** Change groups by size, then newest; past the limit, one Other group. O(g log g). */
function nameChangeGroups(tier: TierName, groups: TriageGroup[], room: number, loose: RecheckRow[], byName: RowOrder): TriageGroup[] {
  const sorted = [...groups].sort((a, b) => b.rows.length - a.rows.length || compareText(b.committedAt ?? '', a.committedAt ?? ''));
  const named = sorted.slice(0, Math.max(0, room));
  const rest = sorted.slice(named.length);
  const otherRows = [...rest.flatMap((group) => group.rows), ...loose];
  for (const group of named) group.rows.sort(byName);
  if (otherRows.length === 0) return named;
  return [...named, { key: `other:${tier}`, kind: 'other', changes: rest.length + (loose.length > 0 ? 1 : 0), rows: otherRows.sort(byName) }];
}

/**
 * Splits the recheck list into the two tiers, each concept once under its strongest reason, leaving
 * out the nightly check's own groups and the concepts in `hidden` (settled while the walk catches
 * up). O(n log n) over rows.
 */
export function triageRecheck(
  recheck: Recheck,
  causes: ReadonlyMap<string, RecheckCauseInfo>,
  locale: string,
  hidden: ReadonlySet<string> = new Set(),
): RecheckTriage {
  const named = nameOrder(locale);
  /** What a person has checked already stands under what they have not. */
  const byName: RowOrder = (a, b) => Number(a.checkedOn !== undefined) - Number(b.checkedOn !== undefined) || named(a.name, b.name);
  const placed = new Set<string>();
  const rowsByReason = new Map(recheck.groups.filter((group) => !MAP_CHECK_REASONS.has(group.reason)).map((group) => [group.reason, group.rows]));
  const reasonGroups: TriageGroup[] = [];
  const gone: RecheckRow[] = [];
  const firstChanges = new Map<string, TriageGroup>();
  const tidyChanges = new Map<string, TriageGroup>();
  const unnamed: RecheckRow[] = [];
  const changes = new Map<string, TriageChange>();
  for (const reason of PLACING_ORDER) {
    const rows: RecheckRow[] = [];
    for (const row of rowsByReason.get(reason) ?? []) {
      const key = rowKey(row);
      if (placed.has(key) || hidden.has(key)) continue;
      placed.add(key);
      if (reason !== 'stale') rows.push(row);
      else if (row.pathGone) gone.push(row);
      else if (!row.commit || !causes.has(row.commit)) unnamed.push(row);
      else {
        const cause = causes.get(row.commit)!;
        const into = isTidyCause(cause, row.commit) ? tidyChanges : firstChanges;
        const change = changes.get(row.commit) ?? {
          commit: row.commit,
          title: titleWithoutHead(cause.subject),
          type: commitType(cause.subject)?.toLowerCase() ?? null,
          committedAt: cause.committedAt,
        };
        changes.set(row.commit, change);
        const group = into.get(row.commit) ?? { key: row.commit, kind: 'change' as const, ...change, rows: [] };
        group.rows.push(row);
        into.set(row.commit, group);
      }
    }
    if (rows.length > 0) reasonGroups.push({ key: `reason:${reason}`, kind: 'reason', reason, rows: rows.sort(byName) });
  }
  if (gone.length > 0) reasonGroups.push({ key: 'gone', kind: 'gone', rows: gone.sort(byName) });
  const firstGroups = [...reasonGroups, ...nameChangeGroups('first', [...firstChanges.values()], NAMED_GROUP_LIMIT - reasonGroups.length, unnamed, byName)];
  const tidyGroups = nameChangeGroups('tidy', [...tidyChanges.values()], NAMED_GROUP_LIMIT, [], byName);
  const count = (groups: TriageGroup[]) => groups.reduce((sum, group) => sum + group.rows.length, 0);
  const first = { tier: 'first' as const, count: count(firstGroups), groups: firstGroups };
  const tidy = { tier: 'tidy' as const, count: count(tidyGroups), groups: tidyGroups };
  return { first, tidy, changes, total: first.count + tidy.count };
}

/** How many listed concepts are there because their file is gone, and because their code moved. O(groups + rows). */
export function staleParts(triage: RecheckTriage): { gone: number; moved: number } {
  let gone = 0;
  let moved = 0;
  for (const group of [...triage.first.groups, ...triage.tidy.groups]) {
    if (group.kind === 'gone') gone += group.rows.length;
    else if (group.kind !== 'reason') moved += group.rows.length;
  }
  return { gone, moved };
}

/** Whether a press of Still true can settle this row: code that moved under a document of its own. */
export function canMarkStillTrue(row: RecheckRow): boolean {
  return row.reason === 'stale' && !row.pathGone && row.docSlug !== null;
}

/**
 * Whether a person's review of the document answers the row: what waits for a person, or a file no
 * mark can bring back. Moved code is answered by Still true.
 */
export function canMarkChecked(row: RecheckRow): boolean {
  return row.docSlug !== null && (row.reason !== 'stale' || row.pathGone === true);
}
