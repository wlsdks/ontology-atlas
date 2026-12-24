import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { lookAtGitAgain } from '@/shared/lib/open-vault/git-look';
import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';
import { heldVaultThroughRust, type HeldVaultThroughRust } from '@/tests/helpers/held-vault-through-rust';
import { bridgeWithHistory, type MadeUpHistory } from '@/tests/helpers/made-up-git-history';
import { waitFor } from '@/tests/helpers/wait-for';
import { resetGitAnswers } from './git-answers';
import { useVaultDocDates, useVaultDocFileDates } from './use-vault-doc-freshness';

const api = vi.hoisted(() => ({ invoke: vi.fn(), root: '/vault' as string | undefined }));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
  invoke: api.invoke,
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime')>()),
  getTauriVaultRootPath: () => api.root,
}));

const COMMITTED = '2026-09-24T02:15:00Z';
const RECOMMITTED = '2026-10-02T00:00:00Z';
const committed = (lastChangedAt: string) => ({ exists: true, lastChangedAt, lastCommit: lastChangedAt });

const note = (title: string) => `---\nkind: capability\ntitle: ${title}\n---\n`;

/** What each commit drew, so a date that flashed for one render is seen. */
let drawn: string[] = [];

/** A note as Git dates it, as its file does, or as undated. */
function Dates() {
  const { index, reading } = useVaultDocDates();
  const files = useVaultDocFileDates();
  const said = [...files].map(([slug, fileDate]) => {
    const date = index.get(slug);
    return `${slug}:${date === undefined ? 'undated' : date === fileDate ? 'file' : date}`;
  });
  const text = `${reading ? 'reading ' : ''}${said.join(' ')}`;
  if (drawn.at(-1) !== text) drawn.push(text);
  return <p data-testid="dates">{text}</p>;
}

describe('when each note of the open folder last changed', () => {
  let folder: HeldVaultThroughRust;
  let history: MadeUpHistory | null;
  const page = () => <FixedLocalVault vault={folder.vault()}><Dates /></FixedLocalVault>;
  const dates = () => screen.getByTestId('dates').textContent;

  beforeEach(async () => {
    drawn = [];
    resetGitAnswers();
    api.root = '/vault';
    folder = await heldVaultThroughRust({ 'a.md': note('A'), 'b.md': note('B') });
    history = { documents: { 'a.md': committed(COMMITTED), 'b.md': committed(COMMITTED) } };
    api.invoke.mockReset();
    api.invoke.mockImplementation(bridgeWithHistory(folder, () => history));
  });
  afterEach(() => resetGitAnswers());

  it('claims no date while Git is first asked, then dates each note by its last commit', async () => {
    render(page());
    await waitFor(() => expect(dates()).toBe(`a:${COMMITTED} b:${COMMITTED}`));
    expect(drawn).toEqual(['reading a:undated b:undated', `a:${COMMITTED} b:${COMMITTED}`]);
  });

  it('dates a note changed since its commit, or never committed, by its file', async () => {
    history = { documents: { 'a.md': committed(COMMITTED) }, uncommitted: ['a.md'] };
    render(page());
    await waitFor(() => expect(dates()).toBe('a:file b:file'));
  });

  it('dates only the saved note by its file until Git is heard again', async () => {
    const { rerender } = render(page());
    await waitFor(() => expect(dates()).toBe(`a:${COMMITTED} b:${COMMITTED}`));
    history = { ...history, uncommitted: ['a.md'] };
    await act(() => folder.save({ 'a.md': note('A again') }));
    rerender(page());
    await waitFor(() => expect(dates()).toBe(`a:file b:${COMMITTED}`));
    expect(drawn.slice(1)).toEqual([`a:${COMMITTED} b:${COMMITTED}`, `a:file b:${COMMITTED}`]);
  });

  it('keeps the dates on screen while history keeps moving, and follows it once it stands', async () => {
    render(page());
    await waitFor(() => expect(dates()).toContain(COMMITTED));
    const answer = bridgeWithHistory(folder, () => history);
    api.invoke.mockImplementation(async () => ({ answer: 'history-moving' }));
    await act(async () => void lookAtGitAgain());
    expect(dates()).toBe(`a:${COMMITTED} b:${COMMITTED}`);

    history = { documents: { 'a.md': committed(RECOMMITTED), 'b.md': committed(COMMITTED) } };
    api.invoke.mockImplementation(answer);
    act(() => void lookAtGitAgain());
    await waitFor(() => expect(dates()).toBe(`a:${RECOMMITTED} b:${COMMITTED}`));
    expect(drawn.join()).not.toContain('file');
  });

  it('keeps what Git said while the folder is not where it was, and asks again once it is back', async () => {
    const at = (folderGone: boolean) => <FixedLocalVault vault={{ ...folder.vault(), folderGone }}><Dates /></FixedLocalVault>;
    const { rerender } = render(at(false));
    await waitFor(() => expect(dates()).toBe(`a:${COMMITTED} b:${COMMITTED}`));
    rerender(at(true));
    history = null;
    await act(async () => void lookAtGitAgain());
    expect(dates()).toBe(`a:${COMMITTED} b:${COMMITTED}`);
    history = { documents: { 'a.md': committed(RECOMMITTED), 'b.md': committed(COMMITTED) } };
    rerender(at(false));
    await waitFor(() => expect(dates()).toBe(`a:${RECOMMITTED} b:${COMMITTED}`));
  });

  it('dates every note by its file in a folder Git cannot read', async () => {
    history = null;
    render(page());
    await waitFor(() => expect(dates()).toBe('a:file b:file'));
  });

  it('dates the bundled example by its files and asks nothing', () => {
    api.root = undefined;
    render(page());
    expect(dates()).toBe('a:file b:file');
    expect(api.invoke).not.toHaveBeenCalled();
  });
});
