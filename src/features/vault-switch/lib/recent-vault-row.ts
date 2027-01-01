import { displayFolderPath } from '@/shared/lib/vault-folder/display-folder-path';
import { computeEditAge, type EditAge } from '@/shared/lib/edit-provenance/edit-age';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';

/** `unknown` is distinct from `ready`: claiming reachability because nothing said otherwise is the failure. */
export type RecentVaultReachability = 'ready' | 'missing' | 'unknown';

export function canOpenReachability(state: RecentVaultReachability): boolean {
  return state !== 'missing';
}

/** What the last read counted. `organization` stands on an organization folder only: its own documents, the jobs taught in it and its sources. */
export interface RecentVaultCounts {
  docCount: number;
  conceptCount: number;
  countedAt: number;
  organization?: { documents: number; jobs: number; sources: number };
}

/** What a folder's record counts, or null while something it would say is not counted. */
export function countsOfFolder(record: LocalFsHandleRecord): RecentVaultCounts | null {
  const { docCount, conceptCount, countedAt, folderKind, organizationDocumentCount: documents, taughtJobCount: jobs, sourceCount: sources } = record;
  if (docCount === undefined || conceptCount === undefined || countedAt === undefined) return null;
  const counted = { docCount, conceptCount, countedAt };
  if (folderKind !== 'fde') return counted;
  // A record from before an organization's own things were counted has no count to show.
  return documents === undefined || jobs === undefined || sources === undefined ? null : { ...counted, organization: { documents, jobs, sources } };
}

/** Null `counts` renders "not counted yet", never `0 documents`. */
export interface RecentVaultRow {
  record: LocalFsHandleRecord;
  key: string;
  name: string;
  path: string | null;
  /** Where the folder it names stands: `path`, or the picked folder of several projects. */
  place: string | null;
  /** How many projects open with it; null for a folder that is opened alone. */
  projects: number | null;
  counts: RecentVaultCounts | null;
  lastAccessedAt: number;
  reachability: RecentVaultReachability;
  isCurrent: boolean;
  /** Code or FDE, as the last read of the folder found it; null when not known. */
  kind: 'code' | 'fde' | null;
}

export function recentVaultRowKey(record: LocalFsHandleRecord): string {
  // The store's identity rule (`recordIdentity` in `entities/local-fs-handle/api/store.ts`),
  // recomputed to keep this module pure; a divergence only warns about a React key.
  return record.desktopRootPath ?? record.id;
}

export function partitionRecentVaultRows(rows: readonly RecentVaultRow[]): {
  listed: RecentVaultRow[];
  missing: RecentVaultRow[];
} {
  return {
    listed: rows.filter((row) => row.reachability !== 'missing'),
    missing: rows.filter((row) => row.reachability === 'missing'),
  };
}

export function buildRecentVaultRows({
  records,
  reachability,
  currentKey,
}: {
  records: ReadonlyArray<LocalFsHandleRecord>;
  reachability: Readonly<Record<string, RecentVaultReachability>>;
  currentKey: string | null;
}): RecentVaultRow[] {
  return records.map((record) => {
    const key = recentVaultRowKey(record);
    const folder = record.choice && record.choice.count > 1 ? record.choice : null;
    return {
      record,
      key,
      name: folder?.name ?? (record.name || record.handle?.name || key),
      path: record.desktopRootPath ?? null,
      place: folder?.folder ?? record.desktopRootPath ?? null,
      projects: folder?.count ?? null,
      counts: countsOfFolder(record),
      lastAccessedAt: record.lastAccessedAt,
      reachability: reachability[key] ?? 'unknown',
      isCurrent: currentKey !== null && key === currentKey,
      kind: record.folderKind ?? null,
    };
  });
}

/**
 * The count's own age, only when it is older than the last opening: `openRecent` writes
 * `lastAccessedAt` before the load that recounts, so a refused folder keeps old numbers. A count
 * newer than the opening needs no word.
 */
export function staleCountAge(row: Pick<RecentVaultRow, 'counts' | 'lastAccessedAt'>, nowMs: number): EditAge | null {
  if (!row.counts || row.counts.countedAt >= row.lastAccessedAt) return null;
  const counted = computeEditAge(row.counts.countedAt, nowMs);
  const opened = computeEditAge(row.lastAccessedAt, nowMs);
  return counted.key === opened.key ? null : counted;
}

/** Where a folder sits, as its row shows it: the folder holding it, and the end of that which none of its namesakes has. */
export interface RecentVaultPlace {
  holder: string;
  differing: string;
}

/**
 * The folder holding `path`, home as `~`; when other rows share its name, `differing` is the shortest
 * end of it that no other holder ends with, so the row leads with few words and the rest stands in its
 * path. A path that is the same as a namesake's differs nowhere. O(s · t) for s segments and t namesakes.
 */
export function recentVaultPlace(path: string | null, namesakePaths: readonly (string | null)[]): RecentVaultPlace | null {
  if (!path) return null;
  /* A Windows path keeps its backslashes; segments split on either separator. */
  const separator = /[\\/]/.exec(displayFolderPath(path))?.[0] ?? '/';
  const holderSegments = (value: string) => {
    const segments = displayFolderPath(value).split(/[\\/]/);
    if (segments.length > 1 && segments[segments.length - 1] === '') segments.pop();
    return segments.length > 1 ? segments.slice(0, -1) : segments;
  };
  const own = holderSegments(path);
  const others = namesakePaths.filter((other): other is string => Boolean(other) && other !== path).map(holderSegments);
  let told = 0;
  for (const other of others) {
    let same = 0;
    while (same < own.length && own.at(-1 - same) === other.at(-1 - same)) same += 1;
    told = Math.max(told, Math.min(same + 1, own.length));
  }
  return { holder: own.join(separator), differing: own.slice(own.length - told).join(separator) };
}
