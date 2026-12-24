import { fireEvent, render, screen } from '@testing-library/react';
import { waitFor } from '@/tests/helpers/wait-for';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clearPublicPullLedger } from '@/shared/lib/git/public-pull-ledger';
import type { ChangeBriefing } from '@/shared/lib/git/tauri-change-briefing';
import type { PublicPullInventory as Inventory, PublicPullVersion } from '@/shared/lib/git/tauri-pr-inventory';

const bridge = vi.hoisted(() => ({ repositories: vi.fn(), read: vi.fn() }));
vi.mock('use-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }));
vi.mock('@/shared/lib/git/tauri-pr-inventory', () => ({ publicPullRepositories: bridge.repositories, readPublicPulls: bridge.read }));
vi.mock('./sources/OriginalSourceBody', () => ({ OriginalSourceBody: ({ source }: { source: { text: string } }) => <div>{source.text}</div> }));
import { PublicPullInventory } from './PublicPullInventory';

const data = { sourceRoot: '/source', head: 'head', snapshot: 'receipt', tip: null, commits: [] } as unknown as ChangeBriefing;
const version = (number: number, digest: string): PublicPullVersion => ({ number, digest, body: 'Author original', bodyPresent: true, title: `PR ${number}`, url: `https://github.com/a/b/pull/${number}`, status: 'open', updatedAt: '2026-01-01T00:00:00Z', fetchedAt: '2026-01-02T00:00:00Z' });
const page = (versions: PublicPullVersion[], more = false): Inventory => ({ status: more ? 'partial' : 'observed', reason: more ? 'page-limit' : 'end-of-list', repository: 'a/b', startEpoch: 0, endEpoch: 1, scanned: versions.length, observedDistinct: versions.length, observedDistinctExact: true, versions, omitted: [], unlistedOmissions: 0, conflicts: [], cursor: more ? 'cursor' : null, canContinue: more, retrySmaller: false, pageSize: 20, movingListUncertain: true, orderingUncertain: false, retryAt: null, restarted: false, attemptedRequests: 2, parsedJsonBodyBytes: 200 });

beforeEach(() => { bridge.repositories.mockReset(); bridge.read.mockReset(); bridge.repositories.mockResolvedValue(['a/b']); });
afterEach(clearPublicPullLedger);

it('opens PR originals directly without offering an inactive agent request', async () => {
  bridge.read.mockResolvedValue(page([version(1, 'a'.repeat(64))]));
  render(<PublicPullInventory data={data} memory="test" />);
  fireEvent.click(await screen.findByRole('button', { name: 'readPrs' }));
  expect(await screen.findByRole('button', { name: /PR 1/ })).toBeVisible();
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(screen.queryByRole('button', { name: 'reviewSelected' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /PR 1/ }));
  expect(screen.getByText(/Author original/)).toBeVisible();
  expect(screen.queryByRole('textbox', { name: 'questionLabel' })).toBeNull();
});

it('shows the identity of an original omitted at the session limit', async () => {
  const retained = [version(1, 'a'.repeat(64)), ...Array.from({ length: 399 }, (_, index) => version(index + 2, (index + 2).toString(16).padStart(64, '0')))];
  bridge.read.mockResolvedValueOnce(page(retained)).mockResolvedValueOnce(page([version(1, 'b'.repeat(64))]));
  render(<PublicPullInventory data={data} memory="test" />);
  fireEvent.click(await screen.findByRole('button', { name: 'readPrs' }));
  await screen.findAllByRole('button', { name: /PR 1/ });
  fireEvent.click(screen.getByRole('button', { name: 'refreshPrs' }));
  await waitFor(() => expect(screen.getByText('sessionLimit')).toBeVisible());
  fireEvent.click(screen.getByRole('button', { name: 'omittedList' }));
  expect(screen.getByText(/#1 · bbbbbbbb · sessionOmittedLimit/)).toBeVisible();
});

it('shows identified omitted PRs and keeps them visible after refresh', async () => {
  const omission = { number: 42, digest: 'd'.repeat(64), updatedAt: '2026-01-01T00:00:00Z', reason: 'record-oversized' };
  bridge.read.mockResolvedValueOnce({ ...page([version(1, 'a'.repeat(64))]), omitted: [omission], unlistedOmissions: 2 })
    .mockResolvedValueOnce(page([]));
  render(<PublicPullInventory data={data} memory="test" />);
  fireEvent.click(await screen.findByRole('button', { name: 'readPrs' }));
  fireEvent.click(await screen.findByRole('button', { name: 'omittedList' }));
  expect(screen.getByText(/#42 · dddddddd/)).toBeVisible();
  expect(screen.getByText('nativeOmittedUnlisted')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'refreshPrs' }));
  await waitFor(() => expect(bridge.read).toHaveBeenCalledTimes(2));
  expect(screen.getByText(/#42 · dddddddd/)).toBeVisible();
});

it('makes no public request until asked and opens only the chosen PR original', async () => {
  bridge.read.mockResolvedValue(page([version(1, 'a'), version(2, 'b')]));
  render(<PublicPullInventory data={data} memory="test" />);
  fireEvent.click(await screen.findByRole('button', { name: 'readPrs' }));
  expect(bridge.read).toHaveBeenCalledTimes(1);
  expect(bridge.read.mock.calls[0][2]).toEqual({ action: 'start', cursor: null });
  expect(screen.getByText(/a\/b · publicChoice/)).toBeVisible();
  fireEvent.click(await screen.findByRole('button', { name: /PR 1/ }));
  expect(screen.getByText(/Author original/)).toBeVisible();
  expect(screen.getByText(/a\/b · publicChoice/)).toBeVisible();
  expect(screen.queryByRole('button', { name: /PR 2/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'backToPrs' }));
  expect(await screen.findByRole('button', { name: /PR 2/ })).toBeVisible();
});

it('retains completed originals and explicitly continues after stopping a read', async () => {
  bridge.read.mockImplementationOnce((_data, _repo, _action, signal: AbortSignal) => new Promise((resolve) => {
    signal.addEventListener('abort', () => resolve({ ...page([version(1, 'a')], true), status: 'cancelled', reason: 'cancelled' }));
  })).mockResolvedValueOnce(page([version(2, 'b')]));
  render(<PublicPullInventory data={data} memory="test" />);
  fireEvent.click(await screen.findByRole('button', { name: 'readPrs' }));
  fireEvent.click(screen.getByRole('button', { name: 'stop' }));
  fireEvent.click(await screen.findByRole('button', { name: 'prMore' }));
  await screen.findByRole('button', { name: /PR 2/ });
  expect(screen.getByRole('button', { name: /PR 1/ })).toBeVisible();
  expect(bridge.read.mock.calls[1][2]).toEqual({ action: 'more', cursor: 'cursor' });
});

it('exposes the active stop action when another briefing view hides the PR panel', async () => {
  bridge.read.mockImplementation((_data, _repo, _action, signal: AbortSignal) => new Promise((resolve) => {
    signal.addEventListener('abort', () => resolve({ ...page([version(1, 'a')], true), status: 'cancelled' }));
  }));
  let active: AbortController | null = null;
  const activity = (controller: AbortController | null) => { active = controller; };
  const view = render(<div><PublicPullInventory data={data} memory="test" onActivity={activity} /></div>);
  fireEvent.click(await screen.findByRole('button', { name: 'readPrs' }));
  await waitFor(() => expect(active).not.toBeNull());
  view.rerender(<div hidden><PublicPullInventory data={data} memory="test" onActivity={activity} /></div>);
  (active as AbortController | null)?.abort();
  await waitFor(() => expect(active).toBeNull());
  view.rerender(<div><PublicPullInventory data={data} memory="test" onActivity={activity} /></div>);
  expect(await screen.findByRole('button', { name: /PR 1/ })).toBeVisible();
});

it('does not render a late response after the source or period scope changes', async () => {
  let finish!: (value: Inventory) => void;
  bridge.read.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
  const view = render(<PublicPullInventory data={data} memory="test" />);
  const button = await screen.findByRole('button', { name: 'readPrs' });
  expect(bridge.read).not.toHaveBeenCalled();
  fireEvent.click(button);
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  view.rerender(<PublicPullInventory data={{ ...data, snapshot: 'next-period' }} memory="test" />);
  finish(page([version(1, 'a')]));
  expect(await screen.findByRole('button', { name: 'readPrs' })).toBeVisible();
  await waitFor(() => expect(screen.queryByRole('button', { name: /PR 1/ })).toBeNull());
});

it('takes the PRs read for one period away when the period changes', async () => {
  bridge.read.mockResolvedValue(page([version(1, 'a')]));
  const view = render(<PublicPullInventory data={data} memory="test" />);
  fireEvent.click(await screen.findByRole('button', { name: 'readPrs' }));
  expect(await screen.findByRole('button', { name: /PR 1/ })).toBeVisible();
  view.rerender(<PublicPullInventory data={{ ...data, snapshot: 'next-period' }} memory="test" />);
  expect(screen.queryByRole('button', { name: /PR 1/ }), 'not for one frame').toBeNull();
  expect(await screen.findByRole('button', { name: 'readPrs' })).toBeVisible();
  expect(screen.queryByRole('button', { name: /PR 1/ })).toBeNull();
});

it('does not cancel an active read when the same receipt is rendered again', async () => {
  let finish!: (value: Inventory) => void;
  bridge.read.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
  const view = render(<PublicPullInventory data={data} memory="test" />);
  fireEvent.click(await screen.findByRole('button', { name: 'readPrs' }));
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  const signal = bridge.read.mock.calls[0][3] as AbortSignal;
  view.rerender(<PublicPullInventory data={{ ...data }} memory="test" />);
  expect(signal.aborted).toBe(false);
  finish(page([version(1, 'a')]));
  expect(await screen.findByRole('button', { name: /PR 1/ })).toBeVisible();
});

it('retires the previous read when the chosen GitHub remote changes', async () => {
  bridge.repositories.mockResolvedValue(['a/b', 'c/d']);
  let finish!: (value: Inventory) => void;
  bridge.read.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
  render(<PublicPullInventory data={data} memory="test" />);
  const select = await screen.findByRole('combobox');
  fireEvent.click(select);
  fireEvent.click(await screen.findByRole('option', { name: 'a/b' }));
  fireEvent.click(await screen.findByRole('button', { name: 'readPrs' }));
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  const signal = bridge.read.mock.calls[0][3] as AbortSignal;
  fireEvent.click(select);
  fireEvent.click(await screen.findByRole('option', { name: 'c/d' }));
  expect(signal.aborted).toBe(true);
  finish(page([version(1, 'a')]));
  await waitFor(() => expect(screen.queryByRole('button', { name: /PR 1/ })).toBeNull());
});

it('keeps conflicting versions distinguishable and surfaces omitted originals', async () => {
  bridge.read.mockResolvedValue({ ...page([version(1, 'aaaa1111'), version(1, 'bbbb2222')]), status: 'partial', conflicts: [1], unlistedOmissions: 1 });
  render(<PublicPullInventory data={data} memory="test" />);
  fireEvent.click(await screen.findByRole('button', { name: 'readPrs' }));
  expect(await screen.findByText('originalsOmitted')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /PR 1.*aaaa1111/ }));
  expect(screen.getByText('versionConflict')).toBeVisible();
  expect(screen.getByText(/aaaa1111/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'backToPrs' }));
  expect(screen.getByRole('button', { name: /PR 1.*bbbb2222/ })).toBeVisible();
});

it('restores scoped originals on return without making another GitHub request', async () => {
  bridge.read.mockResolvedValue(page([version(1, 'a')], true));
  const first = render(<PublicPullInventory data={data} memory="test" />);
  fireEvent.click(await screen.findByRole('button', { name: 'readPrs' }));
  await screen.findByRole('button', { name: /PR 1/ });
  first.unmount();
  render(<PublicPullInventory data={data} memory="test" />);
  expect(await screen.findByRole('button', { name: /PR 1/ })).toBeVisible();
  expect(screen.getByRole('button', { name: 'prMore' })).toBeVisible();
  expect(bridge.read).toHaveBeenCalledTimes(1);
});

it('keeps originals but requests a new scan when navigation interrupts a continuation', async () => {
  let finish!: (value: Inventory) => void;
  bridge.read.mockResolvedValueOnce(page([version(1, 'a')], true))
    .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  const first = render(<PublicPullInventory data={data} memory="test" />);
  fireEvent.click(await screen.findByRole('button', { name: 'readPrs' }));
  fireEvent.click(await screen.findByRole('button', { name: 'prMore' }));
  await waitFor(() => expect(finish).toBeTypeOf('function'));
  first.unmount();
  render(<PublicPullInventory data={data} memory="test" />);
  expect(await screen.findByRole('button', { name: /PR 1/ })).toBeVisible();
  expect(screen.getByText('restartRead')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'prMore' })).toBeNull();
  finish(page([version(2, 'b')]));
  await waitFor(() => expect(screen.queryByRole('button', { name: /PR 2/ })).toBeNull());
});

it('lets the person explicitly clear session copies after hitting the shared limit', async () => {
  bridge.read.mockResolvedValue(page(Array.from({ length: 401 }, (_, index) => version(index + 1, String(index)))));
  render(<PublicPullInventory data={data} memory="test" />);
  fireEvent.click(await screen.findByRole('button', { name: 'readPrs' }));
  expect(await screen.findByText('sessionLimit')).toBeVisible();
  expect(screen.getByRole('button', { name: 'refreshPrs' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'clearSessionResults' }));
  expect(screen.queryByRole('button', { name: /PR 1/ })).toBeNull();
  expect(screen.getByRole('button', { name: 'readPrs' })).toBeEnabled();
  expect(bridge.read).toHaveBeenCalledTimes(1);
});

it('distinguishes an unavailable public read from an empty PR result', async () => {
  bridge.read.mockResolvedValue({ ...page([]), status: 'unavailable', reason: 'unavailable' });
  render(<PublicPullInventory data={data} memory="test" />);
  fireEvent.click(await screen.findByRole('button', { name: 'readPrs' }));
  expect(await screen.findByText('prUnavailablePublic')).toBeVisible();
  expect(screen.queryByText('prEmpty')).toBeNull();
  expect(screen.getByRole('button', { name: 'refreshPrs' })).toBeEnabled();
});

it('retains earlier originals and reports an unavailable refresh', async () => {
  bridge.read.mockResolvedValueOnce(page([version(1, 'a')]))
    .mockResolvedValueOnce({ ...page([]), status: 'unavailable', reason: 'unavailable' });
  render(<PublicPullInventory data={data} memory="test" />);
  fireEvent.click(await screen.findByRole('button', { name: 'readPrs' }));
  await screen.findByRole('button', { name: /PR 1/ });
  fireEvent.click(screen.getByRole('button', { name: 'refreshPrs' }));
  expect(await screen.findByText('prUnavailablePublic')).toBeVisible();
  expect(screen.getByRole('button', { name: /PR 1/ })).toBeVisible();
});

it('reports a later-page network failure while preserving pages read in the same request', async () => {
  bridge.read.mockResolvedValue({ ...page([version(1, 'a')], true), status: 'partial', reason: 'unavailable' });
  render(<PublicPullInventory data={data} memory="test" />);
  fireEvent.click(await screen.findByRole('button', { name: 'readPrs' }));
  expect(await screen.findByText('prUnavailablePublic')).toBeVisible();
  expect(screen.getByRole('button', { name: /PR 1/ })).toBeVisible();
  expect(screen.getByRole('button', { name: 'prMore' })).toBeVisible();
});

it('recovers local remote detection without sending a PR request', async () => {
  bridge.repositories.mockReset();
  bridge.repositories.mockRejectedValueOnce(new Error('unreadable')).mockResolvedValueOnce(['a/b']);
  render(<PublicPullInventory data={data} memory="test" />);
  expect(await screen.findByText('remoteReadFailed')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'retryRemotes' }));
  expect(await screen.findByRole('button', { name: 'readPrs' })).toBeVisible();
  expect(bridge.read).not.toHaveBeenCalled();
});

it('offers a validated GitHub link when a page cannot be read at its smallest size', async () => {
  bridge.read.mockResolvedValue({ ...page([]), status: 'partial', reason: 'scan-cannot-continue' });
  render(<PublicPullInventory data={data} memory="test" />);
  fireEvent.click(await screen.findByRole('button', { name: 'readPrs' }));
  const link = await screen.findByRole('link', { name: 'openPrsOnGitHub' });
  expect(link).toHaveAttribute('href', 'https://github.com/a/b/pulls');
  link.focus();
  expect(link).toHaveFocus();
});

it('never constructs a GitHub recovery link from an unsafe remote value', async () => {
  bridge.repositories.mockResolvedValue(['a/../attacker']);
  bridge.read.mockResolvedValue({ ...page([]), status: 'partial', reason: 'scan-cannot-continue' });
  render(<PublicPullInventory data={data} memory="test" />);
  fireEvent.click(await screen.findByRole('button', { name: 'readPrs' }));
  await screen.findByText('scanCannotContinue');
  expect(screen.queryByRole('link', { name: 'openPrsOnGitHub' })).toBeNull();
});

it('finds a PR beyond the first page and returns to the same filtered row', async () => {
  bridge.read.mockResolvedValue(page(Array.from({ length: 60 }, (_, index) => version(index + 1, String(index)))));
  render(<PublicPullInventory data={data} memory="test" />);
  fireEvent.click(await screen.findByRole('button', { name: 'readPrs' }));
  const search = await screen.findByRole('textbox', { name: 'findPr' });
  fireEvent.change(search, { target: { value: '#60' } });
  const row = screen.getByRole('button', { name: /PR 60/ });
  fireEvent.click(row);
  expect(screen.getByText(/Author original/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'backToPrs' }));
  expect(screen.getByRole('textbox', { name: 'findPr' })).toHaveValue('#60');
  await waitFor(() => expect(screen.getByRole('button', { name: /PR 60/ })).toHaveFocus());
  fireEvent.change(screen.getByRole('textbox', { name: 'findPr' }), { target: { value: 'nothing matches' } });
  expect(screen.getByText('noPrMatch')).toBeVisible();
});

it('finds a PR in a small loaded inventory', async () => {
  bridge.read.mockResolvedValue(page(Array.from({ length: 10 }, (_, index) => version(index + 1, String(index)))));
  render(<PublicPullInventory data={data} memory="small-inventory" />);
  fireEvent.click(await screen.findByRole('button', { name: 'readPrs' }));
  const search = await screen.findByRole('textbox', { name: 'findPr' });
  fireEvent.change(search, { target: { value: '#10' } });
  expect(screen.getByRole('button', { name: /PR 10/ })).toBeVisible();
  expect(screen.queryByRole('button', { name: /PR 1 #1\b/ })).toBeNull();
});
