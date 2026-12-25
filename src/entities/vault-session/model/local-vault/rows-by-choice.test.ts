import { expect, it } from 'vitest';

import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';

import { pathsOf, rowsByChoice } from './rows-by-choice';

const record = (desktopRootPath: string): LocalFsHandleRecord => ({ id: desktopRootPath, desktopRootPath, name: desktopRootPath.split('/').at(-1)!, createdAt: 0, lastAccessedAt: 0, handle: {} as FileSystemDirectoryHandle });
const [web, api, notes] = ['/dev/web/atlas', '/dev/api', '/notes'].map(record) as [LocalFsHandleRecord, LocalFsHandleRecord, LocalFsHandleRecord];
const dev = { folder: '/dev', open: ['/dev/web', '/dev/api', '/dev/blog'] };

it('makes one row of the projects that open together, where the newest of them stood', () => {
  const rows = rowsByChoice([web, notes, api], [dev], new Set());
  expect(rows.map(({ id, choice }) => [id, choice?.name, choice?.count])).toEqual([[web.id, 'dev', 3], [notes.id, undefined, undefined]]);
  expect(pathsOf(rows[0]!)).toEqual(['/dev', '/dev/web/atlas', '/dev/api']);
});

it('stands by one that is there, and by a lost one only where all are lost', () => {
  expect(rowsByChoice([web, api], [dev], new Set([web]))[0]!.id).toBe(api.id);
  expect(rowsByChoice([web, api], [dev], new Set([web, api]))[0]!.id).toBe(web.id);
});

it('leaves a project alone that opens by itself, and a folder beside one', () => {
  const beside = record('/dev/web-old');
  expect(rowsByChoice([web, beside], [{ folder: '/dev', open: ['/dev/web'] }], new Set())).toEqual([web, beside]);
  expect(rowsByChoice([beside], [dev], new Set())).toEqual([beside]);
});
