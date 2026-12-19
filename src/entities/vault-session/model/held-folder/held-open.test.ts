import { afterEach, describe, expect, it, vi } from 'vitest';

import type { DocumentRow, FolderMessage } from '@/shared/lib/open-vault/open-vault-protocol';
import { heldFolderOf, HeldOpen, type HeldFolderState, type HeldSource } from './held-open';

const OPEN = 3;
const doc = (slug: string): DocumentRow => ({ slug, path: `${slug}.md`, title: slug, tags: [], frontmatter: {}, linksOut: [], mtime: 1 });
const progress = (read: number, total: number): FolderMessage => ({ openId: OPEN, revision: 1, type: 'progress', read, total });

function opened(failed: (error: string) => void = () => undefined) {
  let tell: (message: FolderMessage) => void = () => undefined;
  const source: HeldSource = {
    name: 'shop',
    start: async (onMessage) => {
      tell = onMessage;
      return { openId: OPEN, revision: 1 };
    },
    fileAt: (path) => ({ kind: 'file', name: path }) as unknown as FileSystemFileHandle,
  };
  const settled: HeldFolderState[] = [];
  const arriving = vi.fn();
  const open = new HeldOpen(source, { progress: () => undefined, arriving, settled: (held) => settled.push(held), failed });
  return { open, settled, arriving, tell: (message: FolderMessage) => tell(message) };
}

/** The app runtime with `check` as its `open_vault_check`. */
function answerChecks(check: () => Promise<number>) {
  const invoke = vi.fn(async (command: string) => {
    if (command !== 'open_vault_check') throw new Error(`unexpected command: ${command}`);
    return check();
  });
  vi.stubGlobal('isTauri', true);
  vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke } });
  return invoke;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('one open folder', () => {
  it('says the folder failed when the resync a missed message asked for is refused', async () => {
    const failed = vi.fn();
    const { open, tell } = opened(failed);
    await open.start();
    tell({ openId: OPEN, revision: 1, type: 'rows', part: 1, parts: 1, documents: [{ position: 0, removed: 0, rows: [doc('a')] }] });
    tell({ openId: OPEN, revision: 1, type: 'ready' });
    // Revision 3 after 1: a message went missing, so the open asks for the folder again.
    tell({ openId: OPEN, revision: 3, type: 'changed', part: 1, parts: 1, documents: [] });

    await vi.waitFor(() => expect(failed).toHaveBeenCalledWith('read-failed'));
  });

  it('settles a folder read whole before its rows arrive, named by the revision Rust gave it', async () => {
    const { open, settled, arriving, tell } = opened();
    await open.start();
    tell(progress(0, 2));
    tell(progress(2, 2));
    tell({ openId: OPEN, revision: 1, type: 'rows', part: 1, parts: 1, documents: [{ position: 0, removed: 0, rows: [doc('a'), doc('b')] }] });
    expect(settled).toEqual([]);
    tell({ openId: OPEN, revision: 1, type: 'ready' });

    expect(arriving).not.toHaveBeenCalled();
    expect(settled).toHaveLength(1);
    const [held] = settled;
    expect(held!.identity).toEqual({ openId: OPEN, revision: 1 });
    expect(held!.manifest.docs.map((row) => row.slug)).toEqual(['a', 'b']);
    expect([...held!.fileHandles.keys()]).toEqual(['a', 'b']);
    expect(heldFolderOf(held!.manifest)).toBe(held);
    expect(open.held()).toBe(held);
  });

  it('waits for a revision past the one named, and not at all when it is already held', async () => {
    const { open, tell } = opened();
    await open.start();
    tell({ openId: OPEN, revision: 1, type: 'rows', part: 1, parts: 1, documents: [{ position: 0, removed: 0, rows: [doc('a')] }] });
    tell({ openId: OPEN, revision: 1, type: 'ready' });
    const before = open.held()!.identity;
    const change = (revision: number): FolderMessage => ({ openId: OPEN, revision, type: 'changed', part: 1, parts: 1, saved: [[0, revision]] });
    tell(change(2));
    const never = 60_000;
    await open.pastRevision(before, never);

    let isPast = false;
    const waiting = open.pastRevision(open.held()!.identity, never).then(() => {
      isPast = true;
    });
    await Promise.resolve();
    expect(isPast).toBe(false);
    tell(change(3));
    await waiting;
  });

  it('holds what a check found before the check ends, though it arrives after the answer', async () => {
    const { open, tell } = opened();
    await open.start();
    tell({ openId: OPEN, revision: 1, type: 'ready' });
    const invoke = answerChecks(async () => 1);
    await open.check(60_000);
    expect(invoke.mock.lastCall).toEqual(['open_vault_check', { openId: OPEN }, undefined]);

    answerChecks(async () => {
      setTimeout(() => tell({ openId: OPEN, revision: 2, type: 'changed', part: 1, parts: 1 }), 0);
      return 2;
    });
    await open.check(60_000);
    expect(open.held()!.identity!.revision).toBe(2);
  });
});
