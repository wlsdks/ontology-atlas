import { describe, expect, it, vi } from 'vitest';
import type { RecheckGitState } from '@/shared/lib/git/tauri-recheck';
import { RECHECK_PAGE_ROUND, settleStillTrue, undoStillTrue, type SettleBridge } from './recheck-settle';

vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) =>
  (await import('@/tests/helpers/text-commands')).textCommandRuntime(importOriginal));

const HEAD = 'a'.repeat(40);
const LISTED = 'b'.repeat(40);
const PRESS = 'c'.repeat(40);
/** A row's target, listed when the repository stood at `LISTED`. */
const target = (key: string, docSlug = `capabilities/${key}`) => ({ key, docSlug, seen: { document: `${docSlug}.md`, source: null, head: LISTED, codeHead: LISTED, files: [], movedTo: [] } });
const text = (title: string) => `---\nkind: capability\ntitle: ${title}\npath: src/${title}.ts\n---\n\n${title} does one thing.\n`;

/** The recheck's Git commands over a folder in memory: a commit writes the marked text, an undo puts the text before it back. */
function folder(files: Record<string, string>, state: Partial<RecheckGitState> = {}, edited: string[] = [], uncommitted: string[] = []) {
  const disk = new Map(Object.entries(files));
  const committed = new Map<string, string>();
  const calls: { roundId: string; message: string; paths: string[] }[] = [];
  const bridge: SettleBridge = {
    state: async () => ({ repository: true, repoRoot: '/repo', head: HEAD, branch: 'work', remoteDefault: 'main', hold: null, ...state }),
    read: async (path) => disk.get(path) ?? null,
    uncommitted: async (paths) => uncommitted.filter((path) => paths.includes(path)),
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
      return { outcome: 'undone', commit: 'd'.repeat(40), undone: [...paths], skipped: [], detail: null, hold: null };
    },
  };
  return { bridge, disk, calls };
}

describe('Still true on Recheck', () => {
  it('adds exactly one evidence_checked line naming the commit it was listed at, and Undo puts every byte back', async () => {
    const original = text('pay');
    const { bridge, disk, calls } = folder({ 'capabilities/pay.md': original });
    const outcome = await settleStillTrue(bridge, [target('capability:pay', 'capabilities/pay')], 'press-1');
    expect(outcome).toMatchObject({ kind: 'settled', edited: [], unread: [], press: { commit: PRESS, rows: [{ key: 'capability:pay', path: 'capabilities/pay.md' }] } });
    const written = disk.get('capabilities/pay.md')!;
    const added = written.split('\n').filter((line) => !original.split('\n').includes(line));
    expect(added).toEqual([`evidence_checked: ${LISTED}`]);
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
    const outcome = await settleStillTrue(bridge, ['a', 'b', 'c'].map((name) => target(name)), 'press-2');
    expect(calls).toHaveLength(1);
    expect(outcome).toMatchObject({ kind: 'settled', edited: ['b'] });
    if (outcome.kind !== 'settled') throw new Error('not settled');
    expect(outcome.press.rows.map((row) => row.key)).toEqual(['a', 'c']);
    expect(disk.get('capabilities/b.md')).toBe(text('b'));
    await undoStillTrue(bridge, outcome.press);
    expect([...disk.values()]).toEqual(Object.values(files));
  });

  it('tells a document with an edit nobody committed from one that changed since, and sends no mark for the first', async () => {
    const files = Object.fromEntries(['a', 'b', 'c'].map((name) => [`capabilities/${name}.md`, text(name)]));
    const { bridge, calls } = folder(files, {}, ['capabilities/b.md'], ['capabilities/c.md']);
    const outcome = await settleStillTrue(bridge, ['a', 'b', 'c'].map((name) => target(name)), 'p');
    expect(outcome).toMatchObject({ kind: 'settled', edited: ['b'], uncommitted: ['c'], unmarkable: [] });
    expect(calls[0]!.paths).toEqual(['capabilities/a.md', 'capabilities/b.md']);
  });

  it('writes nothing on the remote default branch or without a repository', async () => {
    const held = folder({ 'capabilities/pay.md': text('pay') }, { hold: { reason: 'branch', detail: 'main' } });
    expect(await settleStillTrue(held.bridge, [target('pay')], 'p')).toEqual({ kind: 'held', reason: 'branch', detail: 'main' });
    expect(held.calls).toHaveLength(0);
    const outside = folder({}, { repository: false, head: null });
    expect(await settleStillTrue(outside.bridge, [target('pay')], 'p')).toEqual({ kind: 'failed', detail: 'no Git repository' });
  });

  it('marks the documents it can read and names the one it cannot', async () => {
    const files = Object.fromEntries(['a', 'b', 'c'].map((name) => [`capabilities/${name}.md`, text(name)]));
    const { bridge, disk, calls } = folder(files);
    const read = bridge.read;
    bridge.read = (path) => (path === 'capabilities/b.md' ? Promise.reject(new Error('read refused')) : read(path));
    const outcome = await settleStillTrue(bridge, ['a', 'b', 'c'].map((name) => target(name)), 'p');
    expect(outcome).toMatchObject({ kind: 'settled', edited: [], unread: ['b'] });
    expect(calls[0].paths).toEqual(['capabilities/a.md', 'capabilities/c.md']);
    expect(disk.get('capabilities/b.md')).toBe(text('b'));
  });

  it('commits nothing when no document can be read, and does not call that a refusal', async () => {
    const { bridge, calls } = folder({ 'capabilities/pay.md': text('pay') });
    bridge.read = () => Promise.reject(new Error('read refused'));
    expect(await settleStillTrue(bridge, [target('pay')], 'p')).toEqual({ kind: 'edited', edited: [], uncommitted: [], unmarkable: [], unread: ['pay'], moved: [], offBranch: [], awaitsMerge: [] });
    expect(calls).toHaveLength(0);
  });

  it('calls a press that stopped before the commit a failure, not a refused commit', async () => {
    const silent = folder({ 'capabilities/pay.md': text('pay') });
    silent.bridge.state = () => Promise.reject(new Error('no answer'));
    expect(await settleStillTrue(silent.bridge, [target('pay')], 'p')).toEqual({ kind: 'failed', detail: 'no answer' });
    expect(silent.calls).toHaveLength(0);
  });

  it('calls a press or an Undo that never reached Git not begun, and Git’s own refusal refused', async () => {
    const { bridge } = folder({ 'capabilities/pay.md': text('pay') });
    const pressed = { commit: PRESS, rows: [{ key: 'capability:pay', path: 'capabilities/pay.md' }] };
    for (const code of ['act-busy', 'app-closing']) {
      const busy: SettleBridge = { ...bridge, commit: () => Promise.reject(code), undo: () => Promise.reject(code) };
      expect(await settleStillTrue(busy, [target('capability:pay', 'capabilities/pay')], 'press-1')).toEqual({ kind: 'not-begun', code });
      expect(await undoStillTrue(busy, pressed)).toEqual({ kind: 'not-begun', code });
    }
    const refusing: SettleBridge = { ...bridge, commit: () => Promise.reject('gpg failed') };
    expect(await settleStillTrue(refusing, [target('capability:pay', 'capabilities/pay')], 'press-1')).toEqual({ kind: 'refused', detail: 'gpg failed' });
  });

  it('leaves a document whose frontmatter cannot take the line alone', async () => {
    const { bridge, calls } = folder({ 'capabilities/pay.md': 'No frontmatter here.\n' });
    expect(await settleStillTrue(bridge, [target('pay')], 'p')).toEqual({ kind: 'edited', edited: [], uncommitted: [], unmarkable: ['pay'], unread: [], moved: [], offBranch: [], awaitsMerge: [] });
    expect(calls).toHaveLength(0);
  });

  it('names a document someone saved over while it was committed, beside the mark it kept', async () => {
    const { bridge } = folder({ 'capabilities/pay.md': text('pay') });
    const commit = bridge.commit;
    bridge.commit = async (input) => ({ ...(await commit(input))!, rewritten: ['capabilities/pay.md'] });
    const outcome = await settleStillTrue(bridge, [target('pay')], 'p');
    expect(outcome).toMatchObject({ kind: 'settled', rewritten: ['pay'], press: { rows: [{ key: 'pay' }] } });
  });

  it('names a part whose code moved after it was listed, whether Git or the list said so, and marks the others', async () => {
    const files = Object.fromEntries(['a', 'b', 'c'].map((name) => [`capabilities/${name}.md`, text(name)]));
    const { bridge, calls } = folder(files, {}, ['capabilities/b.md']);
    const commit = bridge.commit;
    bridge.commit = async (input) => {
      expect(input.seen.map((part) => part.document)).toEqual(input.documents.map((document) => document.path));
      const { changedMeanwhile, ...answer } = (await commit(input))!;
      return { ...answer, changedMeanwhile: [], codeMoved: changedMeanwhile };
    };
    const outcome = await settleStillTrue(bridge, [target('a'), target('b'), { ...target('c'), seen: null }], 'p');
    expect(outcome).toMatchObject({ kind: 'settled', moved: ['c', 'b'], edited: [], press: { rows: [{ key: 'a' }] } });
    expect(calls[0].paths).toEqual(['capabilities/a.md', 'capabilities/b.md']);
  });
});
