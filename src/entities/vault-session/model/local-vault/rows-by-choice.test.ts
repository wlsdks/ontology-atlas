import { expect, it, vi } from 'vitest';

import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

import { pathsOf, rowsByChoice } from './rows-by-choice';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: async () => null }));

const record = (desktopRootPath: string): LocalFsHandleRecord => ({ id: desktopRootPath, desktopRootPath, name: desktopRootPath.split('/').at(-1)!, createdAt: 0, lastAccessedAt: 0, handle: {} as FileSystemDirectoryHandle });
const [web, api, notes] = ['/dev/web/atlas', '/dev/api', '/notes'].map(record) as [LocalFsHandleRecord, LocalFsHandleRecord, LocalFsHandleRecord];
const dev = { folder: '/dev', open: ['/dev/web', '/dev/api', '/dev/blog'], moved: [] };

it('makes one row of the projects that open together, where the newest of them stood', () => {
  const rows = rowsByChoice([web, notes, api], [dev], new Map());
  expect(rows.map(({ id, choice }) => [id, choice?.name, choice?.count])).toEqual([[web.id, 'dev', 3], [notes.id, undefined, undefined]]);
  expect(pathsOf(rows[0]!)).toEqual(['/dev', '/dev/web/atlas', '/dev/api']);
});

it('stands by one that is there, and by a lost one only where all are lost', () => {
  expect(rowsByChoice([web, api], [dev], new Map([[web, 'missing']]))[0]!.id).toBe(api.id);
  expect(rowsByChoice([web, api], [dev], new Map([[web, 'missing'], [api, 'missing']]))[0]!.id).toBe(web.id);
});

it('takes with the last row every choice that would be left without one', () => {
  const inside = { folder: '/dev/web', open: ['/dev/web'], moved: [] };
  expect(pathsOf(rowsByChoice([web, api], [dev, inside], new Map())[0]!)).toEqual(['/dev', '/dev/web', '/dev/web/atlas', '/dev/api']);
  // One project alone is a row by its own name, and its choice goes with it all the same.
  expect(rowsByChoice([web], [inside], new Map())[0]!.choice).toMatchObject({ folder: '/dev/web', count: 1, alsoIn: [] });
});

it('leaves a folder beside a project alone', () => {
  const beside = record('/dev/web-old');
  expect(rowsByChoice([beside], [dev], new Map())).toEqual([beside]);
});

it('keeps the older place of a project that moved in the row of its folder, which opens the new one', () => {
  vi.stubGlobal('window', globalThis);
  const moved = { folder: '/dev', open: ['/dev/clients/web', '/dev/api'], moved: [{ from: '/dev/web', to: '/dev/clients/web' }] };
  const [row, ...others] = rowsByChoice([web, api], [moved], new Map([[web, 'grant-needed']]));
  expect(others).toEqual([]);
  expect(row).toMatchObject({ desktopRootPath: '/dev/clients/web/atlas', choice: { count: 2 } });
  expect(getTauriVaultRootPath(row!.handle)).toBe('/dev/clients/web/atlas');
  // What the row takes with it is what was stored.
  expect(pathsOf(row!)).toEqual(['/dev', '/dev/web/atlas', '/dev/api']);
  expect(rowsByChoice([web, api], [moved], new Map([[web, 'ok']])), 'another folder stands there now').toHaveLength(2);
});
