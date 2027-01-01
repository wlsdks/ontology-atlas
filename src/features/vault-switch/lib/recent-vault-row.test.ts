import { describe, expect, it } from 'vitest';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import {
  buildRecentVaultRows,
  canOpenReachability,
  staleCountAge,
  partitionRecentVaultRows,
  recentVaultPlace,
  recentVaultRowKey,
} from './recent-vault-row';
import { displayFolderPath } from '@/shared/lib/vault-folder/display-folder-path';

function record(
  overrides: Partial<LocalFsHandleRecord> & { name: string },
): LocalFsHandleRecord {
  return {
    id: 'current',
    handle: {
      kind: 'directory',
      name: overrides.name,
    } as unknown as FileSystemDirectoryHandle,
    createdAt: 1,
    lastAccessedAt: 1,
    ...overrides,
  };
}

describe('recentVaultRowKey', () => {
  it('identifies a desktop folder by its absolute path', () => {
    expect(
      recentVaultRowKey(record({ name: 'atlas', desktopRootPath: '/Users/dana/atlas' })),
    ).toBe('/Users/dana/atlas');
  });

  it('falls back to the record id when a record holds no path', () => {
    expect(recentVaultRowKey(record({ name: 'atlas' }))).toBe('current');
  });
});

describe('canOpenReachability', () => {
  it('allows a press that can still lead to an opened folder', () => {
    // An unanswered probe must not strand a folder that is still there.
    expect(canOpenReachability('ready')).toBe(true);
    expect(canOpenReachability('unknown')).toBe(true);
  });

  it('refuses a press that is already known to fail', () => {
    expect(canOpenReachability('missing')).toBe(false);
  });
});

describe('buildRecentVaultRows', () => {
  it('carries the stored counts and their age, so a row can say what is inside', () => {
    const rows = buildRecentVaultRows({
      records: [
        record({
          name: 'atlas',
          desktopRootPath: '/Users/dana/atlas',
          docCount: 232,
          conceptCount: 41,
          countedAt: 1_700_000_000_000,
          lastAccessedAt: 1_700_000_500_000,
        }),
      ],
      reachability: { '/Users/dana/atlas': 'ready' },
      currentKey: '/Users/dana/atlas',
    });

    expect(rows[0].counts).toEqual({
      docCount: 232,
      conceptCount: 41,
      countedAt: 1_700_000_000_000,
    });
    expect(rows[0].lastAccessedAt).toBe(1_700_000_500_000);
    expect(rows[0].isCurrent).toBe(true);
    expect(rows[0].path).toBe('/Users/dana/atlas');
  });

  it('reports absent counts as null rather than zero', () => {
    // An unknown count must not render as `0 documents`.
    const rows = buildRecentVaultRows({
      records: [record({ name: 'legacy', desktopRootPath: '/Users/dana/legacy' })],
      reachability: {},
      currentKey: null,
    });

    expect(rows[0].counts).toBeNull();
  });

  it('treats a partially written count as no count', () => {
    // Without `countedAt` a count cannot say how old it is.
    const rows = buildRecentVaultRows({
      records: [
        record({ name: 'half', desktopRootPath: '/Users/dana/half', docCount: 12 }),
      ],
      reachability: {},
      currentKey: null,
    });

    expect(rows[0].counts).toBeNull();
  });

  it('counts an organization folder in its own things, and never shows a count it does not have', () => {
    const acme = { name: 'acme', desktopRootPath: '/Users/dana/acme', docCount: 5, conceptCount: 0, countedAt: 1, folderKind: 'fde' as const };
    const countsOf = (extra: object) => buildRecentVaultRows({ records: [record({ ...acme, ...extra })], reachability: {}, currentKey: null })[0]!.counts;

    expect(countsOf({ organizationDocumentCount: 1, taughtJobCount: 0, sourceCount: 2 })?.organization).toEqual({ documents: 1, jobs: 0, sources: 2 });
    expect(countsOf({ organizationDocumentCount: 1, sourceCount: 2 })).toBeNull();
    expect(countsOf({})).toBeNull();
  });

  it('defaults an unprobed folder to unknown, never to ready', () => {
    // The whole point of the reachability type: absence of bad news is not good news.
    const rows = buildRecentVaultRows({
      records: [record({ name: 'atlas', desktopRootPath: '/Users/dana/atlas' })],
      reachability: {},
      currentKey: null,
    });

    expect(rows[0].reachability).toBe('unknown');
  });

  it('marks only the folder the last session had open', () => {
    const rows = buildRecentVaultRows({
      records: [
        record({ name: 'atlas-old', desktopRootPath: '/Users/dana/atlas-old' }),
        record({ name: 'atlas', desktopRootPath: '/Users/dana/atlas' }),
      ],
      reachability: {},
      currentKey: '/Users/dana/atlas',
    });

    // "Was open last" is a stored fact, independent of list order.
    expect(rows.map((row) => row.isCurrent)).toEqual([false, true]);
  });
});

describe('partitionRecentVaultRows', () => {
  it('keeps every folder that exists in recency order and gathers only the missing ones', () => {
    const rows = buildRecentVaultRows({
      records: [
        record({ name: 'qa-run-a', desktopRootPath: '/tmp/qa-run-a' }),
        record({ name: 'walled', desktopRootPath: '/Users/dana/walled' }),
        record({ name: 'qa-run-b', desktopRootPath: '/tmp/qa-run-b' }),
        record({ name: 'atlas', desktopRootPath: '/Users/dana/atlas' }),
        record({ name: 'unchecked', desktopRootPath: '/Volumes/net/unchecked' }),
      ],
      reachability: {
        '/tmp/qa-run-a': 'missing',
        '/Users/dana/walled': 'unknown',
        '/tmp/qa-run-b': 'missing',
        '/Users/dana/atlas': 'ready',
      },
      currentKey: null,
    });

    const { listed, missing } = partitionRecentVaultRows(rows);
    // Only a folder that is gone leaves the list.
    expect(listed.map((row) => row.name)).toEqual(['walled', 'atlas', 'unchecked']);
    expect(missing.map((row) => row.name)).toEqual(['qa-run-a', 'qa-run-b']);
  });
});

describe('displayFolderPath', () => {
  it.each([
    ['/Users/dana/work/store', '~/work/store'],
    ['/Users/dana', '~'],
    ['/home/dana/notes', '~/notes'],
    ['/private/tmp/store', '/private/tmp/store'],
    ['/Users/Shared/team', '/Users/Shared/team'],
  ])('shows %s as %s', (path, shown) => {
    expect(displayFolderPath(path)).toBe(shown);
  });

  it.each([
    ['/Users/dana/work', '/Users/dana/notes', '~/work'],
    ['/Users/someoneelse/x', '/Users/dana/notes', '/Users/someoneelse/x'],
    ['/Users/dana/work', '/Volumes/disk/notes', '/Users/dana/work'],
    ['/Users/dana/work', null, '/Users/dana/work'],
  ])('shows %s, beside the open folder %s, as %s', (path, own, shown) => {
    expect(displayFolderPath(path, own)).toBe(shown);
  });
});

describe('staleCountAge', () => {
  const now = Date.UTC(2026, 11, 8, 12);
  const hour = 60 * 60 * 1000;
  const row = (lastAccessedAt: number, countedAt: number) => ({
    lastAccessedAt,
    counts: { docCount: 1, conceptCount: 1, countedAt },
  });

  it('names a count older than the last opening', () => {
    expect(staleCountAge(row(now - hour, now - 9 * 24 * hour), now)).toMatchObject({ key: 'weeksAgo' });
  });

  it('says nothing for a count taken after the opening', () => {
    expect(staleCountAge(row(now - 3 * hour, now - 60_000), now)).toBeNull();
  });

  it('says nothing when the count and the opening read the same', () => {
    expect(staleCountAge(row(now - 60_000, now - 62_000), now)).toBeNull();
  });

  it('says nothing without a count', () => {
    expect(staleCountAge({ lastAccessedAt: now, counts: null }, now)).toBeNull();
  });
});

describe('recentVaultPlace', () => {
  it('shows the holding folder alone when no other row shares the name', () => {
    expect(recentVaultPlace('/Users/dana/dev/atlas/docs/ontology', [])).toEqual({ holder: '~/dev/atlas/docs', differing: '' });
  });

  it('names what two namesakes do not share, so the row can lead with it', () => {
    const one = '/Users/dana/work/shop/docs';
    const other = '/Users/dana/work/billing-api/docs';
    expect(recentVaultPlace(one, [one, other])).toEqual({ holder: '~/work/shop', differing: 'shop' });
    expect(recentVaultPlace(other, [one, other])).toEqual({ holder: '~/work/billing-api', differing: 'billing-api' });
  });

  it('leads with no more of the way than tells every namesake apart', () => {
    const paths = ['/Users/dana/dev/atlas/docs/ontology', '/Users/dana/Documents/2026-archive/ontology', '/Users/dana/dev/other/ontology'];
    expect(recentVaultPlace(paths[0], paths)).toEqual({ holder: '~/dev/atlas/docs', differing: 'docs' });
    expect(recentVaultPlace(paths[1], paths)).toEqual({ holder: '~/Documents/2026-archive', differing: '2026-archive' });
    const regions = ['/Users/dana/north/shop/docs', '/Users/dana/south/shop/docs', '/Users/dana/billing/docs'];
    expect(recentVaultPlace(regions[0]!, regions)?.differing).toBe('north/shop');
  });

  it('has no place without a path, and nothing to lead with when a namesake sits in the same folder', () => {
    expect(recentVaultPlace(null, ['/a/b'])).toBeNull();
    expect(recentVaultPlace('/Volumes/Shared/team', ['/Volumes/Shared/team'])).toEqual({ holder: '/Volumes/Shared', differing: '' });
  });
});

describe('recentVaultPlace on Windows paths', () => {
  it('splits on backslashes and keeps them', () => {
    expect(recentVaultPlace('C:\\Users\\dana\\work\\shop\\docs', ['C:\\Users\\dana\\work\\shop\\docs', 'C:\\Users\\dana\\work\\billing\\docs'])).toEqual({
      holder: 'C:\\Users\\dana\\work\\shop',
      differing: 'shop',
    });
  });

  it('names the holder of a lone Windows folder', () => {
    expect(recentVaultPlace('C:\\Users\\dana\\work\\shop\\docs', [])).toEqual({ holder: 'C:\\Users\\dana\\work\\shop', differing: '' });
  });

  it('ignores a trailing separator', () => {
    expect(recentVaultPlace('D:\\notes\\', [])).toEqual({ holder: 'D:', differing: '' });
  });
});

