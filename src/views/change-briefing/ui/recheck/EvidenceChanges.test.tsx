import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import en from '../../../../../messages/en.json';
import type { EvidenceChanges as Told, FinishedWork } from '@/shared/contract/git';
import { clearArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import type { RecheckRow } from '../../model/recheck';
import { EvidenceChanges } from './EvidenceChanges';

const git = vi.hoisted(() => ({ read: vi.fn(), patch: vi.fn(), look: vi.fn() }));
vi.mock('../../model/use-evidence-changes', () => ({ useEvidenceChanges: (_row: unknown, commits: readonly string[]) => git.read(commits) }));
vi.mock('@/shared/lib/git/tauri-change-briefing', () => ({ gitSourceBriefingPatch: git.patch }));
vi.mock('@/shared/lib/open-vault/git-look', () => ({ lookAtGitAgain: git.look }));

const COMMITS = ['a', 'b', 'c', 'd', 'e'].map((letter) => letter.repeat(40));
const workOf = (tip: string): FinishedWork => ({
  sourceRoot: '/code', head: 'f'.repeat(40), base: '0'.repeat(40), tip, branch: null, commitsAhead: null,
  subject: `feat(pay): step ${tip[0]}`, message: '', committedAt: '2026-12-20T06:00:00.000Z',
  files: [{ path: `src/pay/${tip[0]}.ts`, lines: { added: 1, removed: 1 } }], filesLeftOut: 0, passedOver: 0,
});
const row = { reason: 'stale', nodeId: 'capability:pay', docSlug: 'capabilities/pay', name: 'Pay' } as unknown as RecheckRow;
const draw = (commits = COMMITS) => render(<IntlProvider locale="en" messages={en} timeZone="UTC"><EvidenceChanges row={row} commits={commits} /></IntlProvider>);
const files = () => screen.getAllByTestId('last-work-file').map((file) => [file.dataset.path, within(file).getByRole('button').getAttribute('aria-expanded')]);

beforeEach(() => {
  git.read.mockImplementation((commits: readonly string[]): Told => ({ kind: 'found', changes: commits.map(workOf) }));
  git.patch.mockResolvedValue({ status: 'ready', patch: '@@ -1 +1 @@\n-one day\n+two days\n', truncated: false });
});
afterEach(() => {
  cleanup();
  clearArrivalMemory();
  vi.clearAllMocks();
});

it('opens on the lines the newest commit changed, and reads no other file until it is pressed', async () => {
  draw();
  expect(screen.getAllByTestId('recheck-evidence-commit')[0]).toHaveTextContent('step a · aaaaaaaa · New feature · Dec 20');
  await waitFor(() => expect(screen.getByTestId('last-work-lines')).toHaveTextContent('-one day+two days'));
  expect(files()).toEqual([['src/pay/a.ts', 'true'], ['src/pay/b.ts', 'false'], ['src/pay/c.ts', 'false']]);
  expect(git.patch.mock.calls.map((call) => call.at(-1))).toEqual(['src/pay/a.ts']);
  fireEvent.click(within(screen.getAllByTestId('last-work-file')[1]!).getByRole('button'));
  await waitFor(() => expect(git.patch.mock.calls.map((call) => call.at(-1))).toEqual(['src/pay/a.ts', 'src/pay/b.ts']));
});

it('reads older commits when asked for, and leaves what stood as it was', () => {
  draw();
  expect(git.read.mock.calls.every(([commits]) => commits.length === 3)).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Show 2 more commits' }));
  expect(git.read).toHaveBeenLastCalledWith(COMMITS.slice(3));
  expect(files().map(([path, open]) => `${path} ${open}`)).toEqual(['src/pay/a.ts true', 'src/pay/b.ts false', 'src/pay/c.ts false', 'src/pay/d.ts false', 'src/pay/e.ts false']);
  expect(screen.queryByRole('button', { name: /more commit/ })).toBeNull();
});

it('offers to read again what Git refused, but not where the older commits were never cloned', () => {
  git.read.mockReturnValue({ kind: 'unread', why: 'unreadable' });
  draw(COMMITS.slice(0, 1));
  expect(screen.getByRole('status')).toHaveTextContent('The changed lines in the code this document names could not be read.');
  fireEvent.click(screen.getByRole('button'));
  expect(git.look).toHaveBeenCalledOnce();
  cleanup();
  git.read.mockReturnValue({ kind: 'unread', why: 'history-cut' });
  draw(COMMITS.slice(0, 1));
  expect(screen.queryByRole('button')).toBeNull();
});
