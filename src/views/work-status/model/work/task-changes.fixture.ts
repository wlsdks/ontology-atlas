import type { ChangedFile, Place, PlaceOf, SharedWith } from '@/shared/contract/work-changes';

import { linesOf, sumOf, type ReadChanges } from './changed-parts';

export const concept = (name: string): PlaceOf => ({ kind: 'concept', concept: name, note: `capabilities/${name}` });
export const folder = (path: string): PlaceOf => ({ kind: 'folder', folder: path });

export const counted = (path: string, added: number, removed: number, patch: Partial<ChangedFile> = {}): Omit<ChangedFile, 'place'> => ({
  path, how: { kind: 'edited' }, lines: { kind: 'counted', added, removed }, kind: 'code', changedAt: '2026-12-25T00:00:00.000Z', ...patch,
});

export interface PlacedFiles {
  of: PlaceOf;
  files: Omit<ChangedFile, 'place'>[];
  sharedWith?: SharedWith[];
}

/** An answer about one task, its total the sum of its files as Rust adds them. */
export function changesIn(placed: readonly PlacedFiles[]): ReadChanges {
  const files = placed.flatMap(({ files: held }, place) => held.map((file) => ({ ...file, place })));
  const places: Place[] = placed.map(({ of, sharedWith = [] }) => ({ of, sharedWith }));
  return { kind: 'read', since: 'a'.repeat(40), total: { files: files.length, ...sumOf(files.map(linesOf)), extent: 'whole' }, uncommitted: 0, landed: 'not-seen', files, places };
}

/** `count` files over `places` folders, each of another size. */
export const manyFiles = (count: number, places: number): ReadChanges =>
  changesIn(Array.from({ length: places }, (_, place) => ({
    of: folder(`src/part-${place}`),
    files: Array.from({ length: count }, (__, index) => index).filter((index) => index % places === place).map((index) => counted(`src/part-${place}/file-${index}.ts`, (index * 7) % 90, (index * 3) % 40, index === 0 ? { how: { kind: 'deleted' } } : {})),
  })));
