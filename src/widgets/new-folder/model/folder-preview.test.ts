import { describe, expect, it } from 'vitest';

import { starterScaffold } from '@/entities/vault-session';

import { folderPreviewRows, writtenPreviewPaths } from './folder-preview';
import { newFolderShape, type NewFolderHolds, type NewFolderPlacedKind } from './use-new-folder';

const CASES: readonly [NewFolderPlacedKind, NewFolderHolds][] = [
  ['organization', 'map'],
  ['empty', 'map'],
  ['empty', 'wiki'],
  ['empty', 'both'],
];

describe('the preview of a new folder', () => {
  it.each(CASES)('marks as written exactly what Create writes for %s holding %s', (kind, holds) => {
    const scaffold = starterScaffold(newFolderShape(kind, holds));
    const shown = writtenPreviewPaths(folderPreviewRows(kind, holds));
    const covers = (path: string, target: string) => path === target || (path.endsWith('/') && target.startsWith(path));
    const files = [...scaffold.concepts, ...scaffold.guides, ...scaffold.agentConfig];

    for (const file of files) {
      expect(shown.filter((path) => covers(path, file)), file).toHaveLength(1);
    }
    for (const path of shown) {
      const writtenUnder = files.some((file) => covers(path, file));
      expect(writtenUnder || scaffold.folders.includes(path.slice(0, -1)), path).toBe(true);
    }
    for (const folder of scaffold.folders) expect(shown.some((path) => path.startsWith(`${folder}/`)), folder).toBe(true);
  });

  it('shows an organization folder what the agent fills later, not as written', () => {
    const later = folderPreviewRows('organization', 'map').filter((row) => !row.written).map((row) => row.path);
    expect(later).toEqual(expect.arrayContaining(['organization/units/', 'organization/goals/', 'sources/kickoff.md']));
    expect(folderPreviewRows('organization', 'map').filter((row) => row.holds !== null)).toHaveLength(7);
  });

  it('hands each starter concept to the map only when the folder holds one', () => {
    expect(folderPreviewRows('empty', 'map').filter((row) => row.holds).map((row) => row.holds)).toEqual(['project', 'domain', 'capability', 'element']);
    expect(folderPreviewRows('empty', 'wiki').some((row) => row.holds)).toBe(false);
  });
});
