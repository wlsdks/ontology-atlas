import type { ChangeSince, ListedPart } from '@/shared/lib/git/tauri-recheck';
import type { BriefingCommit } from '@/shared/lib/git/tauri-change-briefing';
import { compareText, nameOrder } from '@/shared/lib/locale-text/text-order';
import { commitType, isMarkedBreaking, isRevert, titleWithoutHead } from './change-digest';
import { MAP_CHECK_REASONS, type Recheck, type RecheckReason, type RecheckRow } from './recheck';

/**
 * Recheck's two tiers (`docs/specs/2026-12-17-recheck-page.md`): what to look at first, and the
 * concepts whose code only changed in commits that say they tidied it. Inside a tier, one group per
 * change: the newest that is not a tidy-up, or else the one that last moved the cited files.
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

/** The change a row is told by, as its group and its details name it. */
export interface TriageChange {
  commit: string;
  /** The change's title without its type, label or merge wrapper. */
  title: string;
  /** The commit's type as written, lower case; null when it has none. */
  type: string | null;
  committedAt: string;
}

export interface TriageGroup extends Partial<TriageChange> {
  /** `reason:<reason>`, `gone`, `<tier>:<commit>`, or `other:<tier>`. */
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
  /** The change each listed row is told by, by its commit, whichever group the row stands in. */
  changes: ReadonlyMap<string, TriageChange>;
  /** Distinct concepts in both tiers; the tab's count. */
  total: number;
}

/** The order a concept listed for several reasons is placed by: its strongest one. */
const PLACING_ORDER: readonly RecheckReason[] = ['raised', 'changed-since-review', 'unverifiable', 'stale'];

export const rowKey = (row: Pick<RecheckRow, 'nodeId' | 'docSlug'>) => row.nodeId ?? `doc:${row.docSlug}`;

/** The scope of a press on this row alone. */
export const rowScope = (row: RecheckRow) => `row:${rowKey(row)}`;

/** What a row was listed for: its part, the reason, and the change behind it. A mark settles this, not the part. */
export const rowStand = (row: RecheckRow) => [rowKey(row), row.reason, row.pathGone ? 'gone' : 'moved', row.commit ?? `${row.path}@${row.changedAt}`].join('\0');

/** `recheck` with the rows an Undo brought back that its last reading does not list yet. O(rows). */
export function withReturned(recheck: Recheck, returned: readonly RecheckRow[]): Recheck {
  const listed = new Set(recheck.groups.flatMap((group) => group.rows.map(rowKey)));
  const missing = returned.filter((row) => !listed.has(rowKey(row)));
  if (missing.length === 0) return recheck;
  const stale = recheck.groups.find((group) => group.reason === 'stale');
  const groups = recheck.groups.filter((group) => group !== stale);
  return { ...recheck, groups: [...groups, { ...stale, reason: 'stale', rows: [...(stale?.rows ?? []), ...missing] }], total: recheck.total + missing.length };
}

/** One change can stand in both tiers: a tidy-up for one part, the last of several changes for another. */
export const changeGroupKey = (tier: TierName, commit: string) => `${tier}:${commit}`;

type RowOrder = (a: RecheckRow, b: RecheckRow) => number;

function causeCommit(commit: string, cause: RecheckCauseInfo): BriefingCommit {
  return { hash: commit, subject: cause.subject, committedAt: cause.committedAt, paths: [] };
}

const changeOf = (cause: RecheckCauseInfo): Omit<TriageChange, 'commit'> => ({ title: titleWithoutHead(cause.subject), type: commitType(cause.subject)?.toLowerCase() ?? null, committedAt: cause.committedAt });

/** Whether the change named by `cause` says it only tidied code: a tidy-up type, not marked breaking, not a revert. */
export function isTidyCause(cause: RecheckCauseInfo | undefined, commit: string): boolean {
  if (!cause) return false;
  const type = commitType(cause.subject)?.toLowerCase();
  const read = causeCommit(commit, cause);
  return Boolean(type && TIDY_TYPES.has(type)) && !isMarkedBreaking(read) && !isRevert(read);
}

/** What is known of the changes behind a part since its document was last checked. */
export interface ChangesBehind {
  /** There is at least one, and each only tidied code. */
  onlyTidied: boolean;
  /** The newest that did more, with a cited file it touched; null when none did or they are not known. */
  untidy: (RecheckCauseInfo & { commit: string; path: string }) | null;
}

/** The commits behind one part of an answer, newest first; `null` when Git could not say. O(changes). */
export function commitsBehind(part: Pick<ListedPart, 'changes'>, changes: readonly ChangeSince[]): readonly ChangeSince[] | null {
  if (!part.changes || part.changes.some(({ change }) => !changes[change])) return null;
  return part.changes.map(({ change }) => changes[change]!);
}

/** Reads the changes behind one part of an answer, newest first. O(changes). */
export function changesBehind(part: Pick<ListedPart, 'changes'>, changes: readonly ChangeSince[]): ChangesBehind {
  if (!part.changes || part.changes.some(({ change }) => !changes[change])) return { onlyTidied: false, untidy: null };
  const isTidy = ({ commit, breaking, reverts, ...cause }: ChangeSince) => !breaking && !reverts && isTidyCause(cause, commit);
  const found = part.changes.find(({ change }) => !isTidy(changes[change]));
  if (!found) return { onlyTidied: part.changes.length > 0, untidy: null };
  const { commit, subject, committedAt } = changes[found.change];
  return { onlyTidied: false, untidy: { commit, subject, committedAt, path: found.path } };
}

/** What the page knows beyond the list; whatever is left out counts as not known. */
export interface TriageKnown {
  /** By `rowStand`. */
  behind?: ReadonlyMap<string, ChangesBehind>;
  /** The `rowStand` of each row settled while the walk catches up. */
  hidden?: ReadonlySet<string>;
  /** How many rows were settled in each group, by its key: one with none left keeps its place, empty. */
  settledIn?: ReadonlyMap<string, number>;
}

/**
 * Change groups by size, then newest; past the limit, one Other group. What was settled still counts
 * in a group's size, so no card moves under the pointer that settles its rows. O(g log g).
 */
function nameChangeGroups(tier: TierName, groups: TriageGroup[], settledIn: ReadonlyMap<string, number>, room: number, loose: RecheckRow[], byName: RowOrder): TriageGroup[] {
  const size = (group: TriageGroup) => group.rows.length + (settledIn.get(group.key) ?? 0);
  const sorted = [...groups].sort((a, b) => size(b) - size(a) || compareText(b.committedAt ?? '', a.committedAt ?? ''));
  const named = sorted.slice(0, Math.max(0, room));
  const rest = sorted.slice(named.length);
  const otherRows = [...rest.flatMap((group) => group.rows), ...loose];
  for (const group of named) group.rows.sort(byName);
  if (otherRows.length === 0) return named;
  return [...named, { key: `other:${tier}`, kind: 'other', changes: rest.length + (loose.length > 0 ? 1 : 0), rows: otherRows.sort(byName) }];
}

/**
 * Splits the recheck list into the two tiers, each concept once under its strongest reason, leaving
 * out the nightly check's own groups and the hidden rows. O(n log n) over rows.
 */
export function triageRecheck(
  recheck: Recheck,
  causes: ReadonlyMap<string, RecheckCauseInfo>,
  locale: string,
  { behind = new Map(), hidden = new Set(), settledIn = new Map() }: TriageKnown = {},
): RecheckTriage {
  const named = nameOrder(locale);
  /** What a person has checked already stands under what they have not. */
  const byName: RowOrder = (a, b) => Number(a.checkedOn !== undefined) - Number(b.checkedOn !== undefined) || named(a.name, b.name);
  const placed = new Set<string>();
  const rowsByReason = new Map(recheck.groups.filter((group) => !MAP_CHECK_REASONS.has(group.reason)).map((group) => [group.reason, group.rows]));
  const reasonGroups: TriageGroup[] = [];
  const gone: RecheckRow[] = [];
  const changeGroups = { first: new Map<string, TriageGroup>(), tidy: new Map<string, TriageGroup>() };
  const unnamed: RecheckRow[] = [];
  const changes = new Map<string, TriageChange>();
  const groupOf = (tier: TierName, commit: string, cause: RecheckCauseInfo): TriageGroup => {
    const into = changeGroups[tier];
    const group = into.get(commit) ?? { key: changeGroupKey(tier, commit), kind: 'change', commit, ...changeOf(cause), rows: [] };
    into.set(commit, group);
    return group;
  };
  const subjects = new Map(causes);
  /** The change a stale row is told by: the newest that did more than tidy, or the one that moved it last. */
  const tellChange = (row: RecheckRow) => {
    const known = behind.get(rowStand(row));
    const commit = known?.untidy?.commit ?? row.commit;
    const cause = commit ? subjects.get(commit) : undefined;
    if (commit && cause) changes.set(commit, { commit, ...changeOf(cause) });
    const untidy = known?.untidy && known.untidy.commit !== row.commit ? known.untidy : null;
    const told: RecheckRow = { ...row, behind: untidy ? { commit: untidy.commit, path: untidy.path, changedAt: untidy.committedAt } : undefined };
    return { known, commit, cause, told };
  };
  const staleRows = new Map((rowsByReason.get('stale') ?? []).map((row) => [rowKey(row), row]));
  for (const { untidy } of behind.values()) if (untidy) subjects.set(untidy.commit, untidy);
  for (const key of settledIn.keys()) {
    for (const tier of ['first', 'tidy'] as const) {
      const commit = key.startsWith(`${tier}:`) ? key.slice(tier.length + 1) : '';
      const cause = subjects.get(commit);
      if (cause) groupOf(tier, commit, cause);
    }
  }
  for (const reason of PLACING_ORDER) {
    const rows: RecheckRow[] = [];
    for (const row of rowsByReason.get(reason) ?? []) {
      const key = rowKey(row);
      if (placed.has(key) || hidden.has(rowStand(row))) continue;
      placed.add(key);
      if (reason === 'changed-since-review' || reason === 'unverifiable') {
        const moved = staleRows.get(key);
        rows.push(moved && !hidden.has(rowStand(moved)) ? { ...row, alsoMoved: tellChange(moved).told } : row);
      } else if (reason !== 'stale') rows.push(row);
      else if (row.pathGone) gone.push(row);
      else {
        const { known, commit, cause, told } = tellChange(row);
        if (!commit || !cause) {
          unnamed.push(row);
          continue;
        }
        const isTidy = known?.onlyTidied === true && isTidyCause(cause, commit);
        groupOf(isTidy ? 'tidy' : 'first', commit, cause).rows.push(told);
      }
    }
    if (rows.length > 0) reasonGroups.push({ key: `reason:${reason}`, kind: 'reason', reason, rows: rows.sort(byName) });
  }
  if (gone.length > 0) reasonGroups.push({ key: 'gone', kind: 'gone', rows: gone.sort(byName) });
  const firstGroups = [...reasonGroups, ...nameChangeGroups('first', [...changeGroups.first.values()], settledIn, NAMED_GROUP_LIMIT - reasonGroups.length, unnamed, byName)];
  const tidyGroups = nameChangeGroups('tidy', [...changeGroups.tidy.values()], settledIn, NAMED_GROUP_LIMIT, [], byName);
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

/** How many listed rows wait for a decision, which is not a part that fell behind. O(groups). */
export function toDecide(triage: RecheckTriage): number {
  return triage.first.groups.find((group) => group.reason === 'raised')?.rows.length ?? 0;
}

/** Whether a press of Still true can settle this row: code that moved under a document of its own. */
export function canMarkStillTrue(row: RecheckRow): boolean {
  return row.reason === 'stale' && !row.pathGone && row.docSlug !== null;
}

/**
 * Whether a person's review of the document answers the row: a file no mark can bring back, or a
 * document that changed since. Moved code is answered by Still true, and an open question only in the
 * document, where the answer is written.
 */
export function canMarkChecked(row: RecheckRow): boolean {
  return row.docSlug !== null && row.reason !== 'raised' && (row.reason !== 'stale' || row.pathGone === true);
}
