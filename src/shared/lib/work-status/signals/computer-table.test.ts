import { describe, expect, it } from 'vitest';
import type { WorktreeActivity } from '../tauri-work-status';
import { creditedFilesOf } from './computer-table';

function activity(patch: Partial<WorktreeActivity> = {}): WorktreeActivity {
  return { stamp: 's', commits: [], onBase: false, uncommitted: 0, latestFile: null, files: [], removedFiles: [], readAtMs: 0, behind: 0, unpushed: 0, committedFiles: [], committedCount: 0, inBase: false, whole: true, ...patch };
}

describe('files credited', () => {
  it('names uncommitted files, then committed ones, and counts past the names read', () => {
    const read = activity({ uncommitted: 5, files: [{ path: 'a.ts', changedAt: null, isNew: false }, { path: 'b.ts', changedAt: null, isNew: false }], committedFiles: ['b.ts', 'c.ts'], committedCount: 70 });
    expect(creditedFilesOf(read, 1)).toEqual({ names: ['a.ts', 'b.ts', 'c.ts'], total: 3 + 3 + 68 });
  });

  it('credits a folder two agents share to neither', () => {
    expect(creditedFilesOf(activity({ files: [{ path: 'a.ts', changedAt: null, isNew: false }], uncommitted: 1 }), 2)).toBeNull();
    expect(creditedFilesOf(undefined, 1)).toBeNull();
  });
});
