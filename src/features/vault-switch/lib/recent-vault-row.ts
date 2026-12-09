import { computeEditAge, type EditAge } from '@/shared/lib/edit-provenance/edit-age';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';

/** `unknown` is distinct from `ready`: claiming reachability because nothing said otherwise is the failure. */
export type RecentVaultReachability = 'ready' | 'missing' | 'unknown';

export function canOpenReachability(state: RecentVaultReachability): boolean {
  return state !== 'missing';
}

/** Null `counts` renders "not counted yet", never `0 documents`. */
export interface RecentVaultRow {
  record: LocalFsHandleRecord;
  key: string;
  name: string;
  path: string | null;
  counts: { docCount: number; conceptCount: number; countedAt: number } | null;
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
    return {
      record,
      key,
      name: record.name || record.handle?.name || key,
      path: record.desktopRootPath ?? null,
      counts:
        typeof record.docCount === 'number' &&
        typeof record.conceptCount === 'number' &&
        typeof record.countedAt === 'number'
          ? {
              docCount: record.docCount,
              conceptCount: record.conceptCount,
              countedAt: record.countedAt,
            }
          : null,
      lastAccessedAt: record.lastAccessedAt,
      reachability: reachability[key] ?? 'unknown',
      isCurrent: currentKey !== null && key === currentKey,
      kind: record.folderKind ?? null,
    };
  });
}

/** A folder path as a list shows it: the user's own home folder reads `~`, as Finder and shells write it. */
export function displayFolderPath(path: string): string {
  return path.replace(/^\/(?:Users\/(?!Shared(?:\/|$))[^/]+|home\/[^/]+)(?=\/|$)/, '~');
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

/** Where a folder sits, as its row shows it: the part shared with its namesakes, then the part that tells them apart. */
export interface RecentVaultPlace {
  shared: string;
  differing: string;
}

/**
 * The folder holding `path`, home as `~`; when other rows share its name, the leading segments all
 * of their holders share are split off, so the segment that differs can be shown brighter. A path
 * that is the same as a namesake's differs nowhere. O(s · t) for s segments and t namesakes.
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
  if (others.length === 0) return { shared: own.join(separator), differing: '' };
  let common = own.length;
  for (const other of others) {
    let index = 0;
    while (index < common && index < other.length && own[index] === other[index]) index += 1;
    common = index;
  }
  if (common === own.length) return { shared: own.join(separator), differing: '' };
  const shared = own.slice(0, common);
  return { shared: shared.length > 0 ? `${shared.join(separator)}${separator}` : '', differing: own.slice(common).join(separator) };
}
