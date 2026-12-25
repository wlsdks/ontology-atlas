import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { heldFolderOf } from '@/entities/vault-session';
import { lookAtGitAgain } from '@/shared/lib/open-vault/git-look';
import { FixedLocalVault, type FixedVault } from '@/tests/helpers/fixed-local-vault';
import { heldVaultThroughRust, type HeldVaultThroughRust } from '@/tests/helpers/held-vault-through-rust';
import { bridgeWithHistory, type MadeUpHistory } from '@/tests/helpers/made-up-git-history';
import { waitFor } from '@/tests/helpers/wait-for';
import { resetGitAnswers } from './git-answers';
import { useMapEvidenceStates, type MapEvidence } from './use-map-evidence-states';

const api = vi.hoisted(() => ({ invoke: vi.fn(), root: '/vault' }));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
  invoke: api.invoke,
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime')>()),
  getTauriVaultRootPath: () => api.root,
}));
vi.mock('@/entities/vault-session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/entities/vault-session')>()),
  useDataSourceMode: () => 'local',
}));

const DOC_TIME = '2026-11-20T00:00:00Z';
const CODE_TIME = '2026-11-25T00:00:00Z';
const LATER = '2026-12-01T00:00:00Z';
const WRITTEN = 'd'.repeat(40);
const capability = (title: string, ...frontmatter: string[]) => `---\nkind: capability\ntitle: ${title}\n${frontmatter.join('\n')}\n---\n`;
const FILES = {
  'capabilities/pay.md': capability('Pay', 'path: src/pay.ts'),
  'capabilities/ship.md': capability('Ship', 'path: src/ship.ts'),
  'capabilities/list.md': capability('List', 'path: src/list.ts'),
};
/** The made-up history's one repository (`site-data`). */
const AROUND = { root: '/repository', connected: false, reached: true, cited: true };
const written = { exists: true, lastChangedAt: DOC_TIME, lastCommit: WRITTEN };
const moved = (lastChangedAt: string, lastCommit: string) => ({ exists: true, lastChangedAt, lastCommit });

/** Every object drawn, in order. */
let drawn: MapEvidence[] = [];

function Evidence({ vault, enabled, screenId }: { vault: FixedVault; enabled: boolean; screenId: string }) {
  const evidence = useMapEvidenceStates({ nodes: heldFolderOf(vault.manifest)?.ontology.nodes, enabled });
  if (drawn.at(-1) !== evidence) drawn.push(evidence);
  return <p data-testid={screenId}>{`${evidence.availability} ${[...evidence.states].map(([id, state]) => `${id.split(':')[1]}:${state}`).sort().join(' ')}`.trim()}</p>;
}

describe('how the open folder stands on the code it cites', () => {
  let folder: HeldVaultThroughRust;
  let history: MadeUpHistory | null;
  const page = ({ vault = folder.vault(), enabled = true, screens = ['map'] }: { vault?: FixedVault; enabled?: boolean; screens?: string[] } = {}) => (
    <FixedLocalVault vault={vault}>{screens.map((screenId) => <Evidence key={screenId} {...{ vault, enabled, screenId }} />)}</FixedLocalVault>
  );
  const shown = (screenId = 'map') => screen.getByTestId(screenId).textContent;
  const asked = () => api.invoke.mock.calls.filter(([command]) => command === 'open_vault_evidence_states').length;

  beforeEach(async () => {
    drawn = [];
    resetGitAnswers();
    api.root = '/vault';
    folder = await heldVaultThroughRust(FILES);
    history = { others: written, cited: { 'src/pay.ts': moved(CODE_TIME, 'a'.repeat(40)), 'src/ship.ts': { exists: false } } };
    api.invoke.mockReset();
    api.invoke.mockImplementation(bridgeWithHistory(folder, () => history));
  });

  it('draws nothing but reading until Git has answered, then each concept as Rust judged it', async () => {
    render(page());
    expect(shown()).toBe('reading');
    await waitFor(() => expect(shown()).toBe('measured list:current pay:stale ship:stale'));
    const { stalePaths, movedPaths } = drawn.at(-1)!;
    expect(stalePaths.get('capability:pay')).toEqual({ path: 'src/pay.ts', citedAs: null, gone: false, changedAt: CODE_TIME, documentChangedAt: DOC_TIME, commit: 'a'.repeat(40), source: AROUND, docSlug: 'capabilities/pay' });
    expect(stalePaths.get('capability:ship')).toEqual({ path: 'src/ship.ts', citedAs: null, gone: true, changedAt: null, documentChangedAt: DOC_TIME, commit: null, source: AROUND, docSlug: 'capabilities/ship' });
    expect(movedPaths).toEqual(new Map([['capability:pay', 'src/pay.ts'], ['capability:ship', 'src/ship.ts']]));
  });

  it('names the cited file that moved last as the cause, and the first listed one that moved beside it', async () => {
    await folder.save({ 'capabilities/pay.md': capability('Pay', 'path: src/pay.ts', 'elements: [src/ledger.ts]') });
    history = { others: written, cited: { 'src/pay.ts': moved(CODE_TIME, 'a'.repeat(40)), 'src/ledger.ts': moved(LATER, 'b'.repeat(40)) } };
    render(page());
    await waitFor(() => expect(shown()).toContain('pay:stale'));
    const { stalePaths, movedPaths } = drawn.at(-1)!;
    expect(stalePaths.get('capability:pay')).toEqual({ path: 'src/ledger.ts', citedAs: null, gone: false, changedAt: LATER, documentChangedAt: DOC_TIME, commit: 'b'.repeat(40), source: AROUND, docSlug: 'capabilities/pay' });
    expect(movedPaths.get('capability:pay')).toBe('src/pay.ts');
  });

  it('keeps a concept current when its moved file changed in comments alone', async () => {
    history = { ...history, texts: [{ path: 'src/pay.ts', commit: WRITTEN, before: '// Pays.\npay();\n', after: '// Pays the order.\npay();\n' }] };
    render(page());
    await waitFor(() => expect(shown()).toBe('measured list:current pay:current ship:stale'));
  });

  it('keeps the drawn states through a save, and the same object while the answer is equal', async () => {
    const { rerender } = render(page());
    await waitFor(() => expect(shown()).toContain('measured'));
    const first = drawn.at(-1);
    await act(() => folder.save({ 'capabilities/pay.md': `${FILES['capabilities/pay.md']}More.\n` }));
    rerender(page());
    await waitFor(() => expect(asked()).toBe(2));
    await act(() => Promise.resolve());
    expect(drawn.at(-1)).toBe(first);
    expect(drawn).toHaveLength(2);
  });

  it('names a connected code folder that cannot be read, and draws no state of its concepts', async () => {
    const away = { root: '/work/code', connected: true, reached: false, cited: true };
    const sources = [{ ...AROUND, cited: false }, away];
    const untold = [{ concept: 0, source: 1 }];
    api.invoke.mockImplementation(async (command: string, args: unknown) =>
      command === 'open_vault_evidence_states' ? { answer: 'measured', current: [], changed: [], untold, sources } : bridgeWithHistory(folder, () => history)(command, args as never));
    render(page());
    await waitFor(() => expect(shown()).toBe('unreadable'));
    expect(drawn.at(-1)!.unreached).toEqual([away]);
    expect([...drawn.at(-1)!.untold.values()]).toEqual([away]);
  });

  it('names the concepts a history cut short leaves untold, and drops them at the look after the rest is fetched', async () => {
    let untold = [{ concept: 0, source: 0 }, { concept: 1, source: 0 }];
    api.invoke.mockImplementation(async (command: string, args: unknown) =>
      command === 'open_vault_evidence_states' ? { answer: 'measured', current: [], changed: [], untold, sources: [AROUND] } : bridgeWithHistory(folder, () => history)(command, args as never));
    render(page());
    await waitFor(() => expect(shown()).toBe('measured'));
    expect([...drawn.at(-1)!.untold.values()]).toEqual([AROUND, AROUND]);
    untold = [];
    act(() => void lookAtGitAgain());
    await waitFor(() => expect(drawn.at(-1)!.untold.size).toBe(0));
  });

  it('follows a commit made outside Atlas at the next look', async () => {
    render(page());
    await waitFor(() => expect(shown()).toContain('pay:stale'));
    history = { others: written };
    act(() => void lookAtGitAgain());
    await waitFor(() => expect(shown()).toBe('measured list:current pay:current ship:current'));
  });

  it('asks once for two screens of one folder, and both draw the same object', async () => {
    render(page({ screens: ['map', 'list'] }));
    await waitFor(() => expect(shown('list')).toContain('measured'));
    expect(shown('map')).toBe(shown('list'));
    expect(asked()).toBe(1);
    expect(drawn).toHaveLength(2);
  });

  it('never draws one folder’s answer for another', async () => {
    const { rerender } = render(page());
    await waitFor(() => expect(shown()).toContain('pay:stale'));
    const other = await heldVaultThroughRust({ 'capabilities/pay.md': FILES['capabilities/pay.md'] });
    api.root = '/other';
    api.invoke.mockImplementation(bridgeWithHistory(other, () => ({ others: written })));
    rerender(page({ vault: other.vault() }));
    expect(shown()).toBe('reading');
    await waitFor(() => expect(shown()).toBe('measured pay:current'));
  });

  it('drops the drawn states once the folder is in no repository, and says it cannot read Git', async () => {
    render(page());
    await waitFor(() => expect(shown()).toContain('measured'));
    history = null;
    act(() => void lookAtGitAgain());
    await waitFor(() => expect(shown()).toBe('unreadable'));
    expect(drawn.at(-1)!.stalePaths.size).toBe(0);
  });

  it('asks again at the next look after a read that failed', async () => {
    api.invoke.mockRejectedValue(new Error('git: fork failed'));
    render(page());
    await waitFor(() => expect(shown()).toBe('unreadable'));
    api.invoke.mockImplementation(bridgeWithHistory(folder, () => history));
    act(() => void lookAtGitAgain());
    await waitFor(() => expect(shown()).toContain('measured'));
  });

  it('names a folder that cites no code, one no folder backs, and a view that draws no evidence, asking nothing of the last two', async () => {
    const { rerender } = render(page({ vault: { ...folder.vault(), handle: null } }));
    expect(shown()).toBe('app-only');
    rerender(page({ enabled: false }));
    expect(shown()).toBe('reading');
    expect(asked()).toBe(0);

    await act(() => folder.save({ 'capabilities/pay.md': capability('Pay'), 'capabilities/ship.md': null, 'capabilities/list.md': null }));
    rerender(page());
    await waitFor(() => expect(shown()).toBe('no-paths'));
  });
});
