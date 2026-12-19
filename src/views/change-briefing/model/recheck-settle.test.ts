import { describe, expect, it, vi } from 'vitest';
import type { RecheckGitState } from '@/shared/lib/git/tauri-recheck';
import { RECHECK_PAGE_ROUND, settleStillTrue, undoStillTrue, type SettleBridge } from './recheck-settle';

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) =>
  (await import('@/tests/helpers/text-commands')).textCommandRuntime(importOriginal));

const HEAD = 'a'.repeat(40);
const PRESS = 'c'.repeat(40);
const text = (title: string) => `---\nkind: capability\ntitle: ${title}\npath: src/${title}.ts\n---\n\n${title} does one thing.\n`;

/** The recheck's Git commands over a folder in memory: a commit writes the marked text, an undo puts the text before it back. */
function folder(files: Record<string, string>, state: Partial<RecheckGitState> = {}, edited: string[] = []) {
  const disk = new Map(Object.entries(files));
  const committed = new Map<string, string>();
  const calls: { roundId: string; message: string; paths: string[] }[] = [];
  const bridge: SettleBridge = {
    state: async () => ({ repository: true, repoRoot: '/repo', head: HEAD, branch: 'work', remoteDefault: 'main', hold: null, ...state }),
    read: async (path) => disk.get(path) ?? null,
    commit: async ({ roundId, message, documents }) => {
      calls.push({ roundId, message, paths: documents.map((document) => document.path) });
      const taken = documents.filter((document) => !edited.includes(document.path));
      for (const document of taken) {
        committed.set(document.path, document.before);
        disk.set(document.path, document.after);
      }
      return { outcome: taken.length ? 'committed' : 'nothing', commit: taken.length ? PRESS : null, written: taken.map((document) => document.path), changedMeanwhile: edited.filter((path) => documents.some((document) => document.path === path)), detail: null, hold: null, restored: [], left: [], copy: null, rewritten: [] };
    },
    undo: async ({ runCommit, paths }) => {
      expect(runCommit).toBe(PRESS);
      for (const path of paths) disk.set(path, committed.get(path)!);
      return { outcome: 'undone', commit: 'd'.repeat(40), undone: [...paths], skipped: [], detail: null };
    },
  };
  return { bridge, disk, calls };
}

describe('Still true on Recheck', () => {
  it('adds exactly one evidence_checked line naming HEAD, and Undo puts every byte back', async () => {
    const original = text('pay');
    const { bridge, disk, calls } = folder({ 'capabilities/pay.md': original });
    const outcome = await settleStillTrue(bridge, [{ key: 'capability:pay', docSlug: 'capabilities/pay' }], 'press-1');
    expect(outcome).toMatchObject({ kind: 'settled', edited: [], press: { commit: PRESS, rows: [{ key: 'capability:pay', path: 'capabilities/pay.md' }] } });
    const written = disk.get('capabilities/pay.md')!;
    const added = written.split('\n').filter((line) => !original.split('\n').includes(line));
    expect(added).toEqual([`evidence_checked: ${HEAD}`]);
    expect(written.split('\n').filter((line) => line !== added[0]).join('\n')).toBe(original);
    expect(calls[0]).toMatchObject({ roundId: RECHECK_PAGE_ROUND, paths: ['capabilities/pay.md'] });
    expect(calls[0].message).toMatch(/^docs: mark 1 concept still true/);
    if (outcome.kind !== 'settled') throw new Error('not settled');
    expect(await undoStillTrue(bridge, outcome.press)).toEqual({ kind: 'undone', keys: ['capability:pay'] });
    expect(disk.get('capabilities/pay.md')).toBe(original);
  });

  it('marks a group in one commit and leaves a document edited since the list was read, named', async () => {
    const files = Object.fromEntries(['a', 'b', 'c'].map((name) => [`capabilities/${name}.md`, text(name)]));
    const { bridge, disk, calls } = folder(files, {}, ['capabilities/b.md']);
    const outcome = await settleStillTrue(bridge, ['a', 'b', 'c'].map((name) => ({ key: name, docSlug: `capabilities/${name}` })), 'press-2');
    expect(calls).toHaveLength(1);
    expect(outcome).toMatchObject({ kind: 'settled', edited: ['b'] });
    if (outcome.kind !== 'settled') throw new Error('not settled');
    expect(outcome.press.rows.map((row) => row.key)).toEqual(['a', 'c']);
    expect(disk.get('capabilities/b.md')).toBe(text('b'));
    await undoStillTrue(bridge, outcome.press);
    expect([...disk.values()]).toEqual(Object.values(files));
  });

  it('writes nothing on the remote default branch or without a repository', async () => {
    const held = folder({ 'capabilities/pay.md': text('pay') }, { hold: { reason: 'branch', detail: 'main' } });
    expect(await settleStillTrue(held.bridge, [{ key: 'pay', docSlug: 'capabilities/pay' }], 'p')).toEqual({ kind: 'held', reason: 'branch', detail: 'main' });
    expect(held.calls).toHaveLength(0);
    const outside = folder({}, { repository: false, head: null });
    expect(await settleStillTrue(outside.bridge, [{ key: 'pay', docSlug: 'capabilities/pay' }], 'p')).toMatchObject({ kind: 'refused' });
  });

  it('says the press was refused, writing nothing, when a document cannot be read', async () => {
    const { bridge, calls } = folder({ 'capabilities/pay.md': text('pay') });
    bridge.read = () => Promise.reject(new Error('read refused'));
    expect(await settleStillTrue(bridge, [{ key: 'pay', docSlug: 'capabilities/pay' }], 'p')).toEqual({ kind: 'refused', detail: 'read refused' });
    expect(calls).toHaveLength(0);
  });

  it('leaves a document whose frontmatter cannot take the line alone', async () => {
    const { bridge, calls } = folder({ 'capabilities/pay.md': 'No frontmatter here.\n' });
    expect(await settleStillTrue(bridge, [{ key: 'pay', docSlug: 'capabilities/pay' }], 'p')).toEqual({ kind: 'edited', edited: ['pay'] });
    expect(calls).toHaveLength(0);
  });
});
