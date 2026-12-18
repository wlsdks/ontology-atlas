import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';
import { heldVaultThroughRust, type HeldVaultThroughRust } from '@/tests/helpers/held-vault-through-rust';
import { bridgeWithHistory, type MadeUpHistory } from '@/tests/helpers/made-up-git-history';
import { waitFor } from '@/tests/helpers/wait-for';
import { resetGitAnswers } from './git-answers';
import { useRecentNotes } from './use-recent-notes';

const api = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
  invoke: api.invoke,
}));

const DAY_MS = 24 * 60 * 60 * 1000;
/** An hour after the held folder's files were written, a second apart (`held-vault-through-rust.ts`). */
const NOW = 1_750_000_000_000 + DAY_MS / 24;
const committed = (daysAgo: number) => {
  const lastChangedAt = new Date(NOW - daysAgo * DAY_MS).toISOString();
  return { exists: true, lastChangedAt, lastCommit: lastChangedAt };
};
const note = (title: string) => `---\nkind: capability\ntitle: ${title}\n---\n`;

function Recent() {
  const commit = useRecentNotes('commit');
  const file = useRecentNotes('file');
  return <p data-testid="recent">{`commit:${commit.join('+')} file:${file.join('+')}`}</p>;
}

let folder: HeldVaultThroughRust;
let history: MadeUpHistory;
const page = () => <FixedLocalVault vault={folder.vault()}><Recent /></FixedLocalVault>;
const recent = () => screen.getByTestId('recent').textContent;

beforeEach(async () => {
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
  resetGitAnswers();
  folder = await heldVaultThroughRust({ 'a.md': note('A'), 'b.md': note('B'), 'c.md': note('C') });
  history = { documents: { 'a.md': committed(3), 'b.md': committed(30), 'c.md': committed(1) } };
  api.invoke.mockReset();
  api.invoke.mockImplementation(bridgeWithHistory(folder, () => history));
});
afterEach(() => {
  vi.restoreAllMocks();
  resetGitAnswers();
});

it('names the notes committed within the week, the newest first, and those whose file was written in it', async () => {
  const { rerender } = render(page());
  await waitFor(() => expect(recent()).toBe('commit:c+a file:c+b+a'));

  // A note saved since its commit is dated by its file, which was just written.
  history = { ...history, uncommitted: ['b.md'] };
  await act(() => folder.save({ 'b.md': note('B again') }));
  rerender(page());
  await waitFor(() => expect(recent()).toBe('commit:b+c+a file:b+c+a'));
});
