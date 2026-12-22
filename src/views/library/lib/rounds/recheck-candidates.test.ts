import { beforeEach, describe, expect, it, vi } from 'vitest';

import { heldFolderOf } from '@/entities/vault-session';
import { heldVaultThroughRust, type HeldVaultThroughRust } from '@/tests/helpers/held-vault-through-rust';
import { bridgeWithHistory, type MadeUpHistory } from '@/tests/helpers/made-up-git-history';
import { readStaleCandidates } from './recheck-candidates';

const api = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
  invoke: api.invoke,
}));

const WRITTEN = { exists: true, lastChangedAt: '2026-11-20T00:00:00Z', lastCommit: 'd'.repeat(40) };
const MOVED = { exists: true, lastChangedAt: '2026-11-25T00:00:00Z', lastCommit: 'a'.repeat(40) };

const noRevision = async () => false;

describe('the notes a recheck may take', () => {
  let folder: HeldVaultThroughRust;
  let history: MadeUpHistory | null;
  const openFolder = () => heldFolderOf(folder.vault().manifest)?.identity ?? null;

  beforeEach(async () => {
    folder = await heldVaultThroughRust({
      'domains/money.md': '---\nkind: domain\ntitle: Money\npath: src/money.ts\n---\n',
      'capabilities/pay.md': '---\nkind: capability\ntitle: Pay\npath: src/pay.ts\n---\n',
      'capabilities/ship.md': '---\nkind: capability\ntitle: Ship\npath: src/gone.ts\n---\n',
    });
    history = { others: WRITTEN, cited: { 'src/pay.ts': MOVED, 'src/money.ts': MOVED, 'src/gone.ts': { exists: false } } };
    api.invoke.mockReset();
    api.invoke.mockImplementation(bridgeWithHistory(folder, () => history));
  });

  it('takes each note whose code moved after it, of any kind, with the commit it was written at', async () => {
    const candidates = await readStaleCandidates(openFolder, noRevision);
    expect(candidates?.map(({ slug }) => slug).sort()).toEqual(['capabilities/pay', 'domains/money']);
    expect(candidates?.find(({ slug }) => slug === 'capabilities/pay')).toMatchObject({
      path: 'capabilities/pay.md', source: null, comparedFrom: WRITTEN.lastCommit, docChangedAt: WRITTEN.lastChangedAt, moved: ['src/pay.ts'],
    });
  });

  it('says it could not look outside a repository and with no folder open, and not that nothing moved', async () => {
    history = null;
    expect(await readStaleCandidates(openFolder, noRevision)).toBeNull();
    expect(await readStaleCandidates(() => null, noRevision)).toBeNull();
  });

  it('asks again of the next revision when a save came in between', async () => {
    const before = openFolder();
    await folder.save({ 'capabilities/pay.md': '---\nkind: capability\ntitle: Pay\npath: src/pay.ts\n---\n\nMore.\n' });
    let held = before;
    // The page takes the saved revision when told; the question is asked again then, not on a timer.
    const revisionPast = vi.fn(async () => { held = openFolder(); return true; });
    const candidates = await readStaleCandidates(() => held, revisionPast);
    expect(candidates).toHaveLength(2);
    expect(revisionPast).toHaveBeenCalledTimes(1);
  });

  it('looks at Git as it is at each pass', async () => {
    await readStaleCandidates(openFolder, noRevision);
    await readStaleCandidates(openFolder, noRevision);
    const looks = api.invoke.mock.calls.map(([, args]) => (args as { look: number }).look);
    expect(looks[1]).toBeGreaterThan(looks[0]!);
  });
});
