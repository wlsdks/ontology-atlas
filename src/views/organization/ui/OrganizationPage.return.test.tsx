import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import { ToastProvider } from '@/shared/ui';

const FIXTURES = join(__dirname, '../../../../src-tauri/crates/organization-documents/tests/fixtures');
const fixture = (name: string) => JSON.parse(readFileSync(join(FIXTURES, name), 'utf8'));
const overview = JSON.parse(readFileSync(join(__dirname, '../../../../tests/e2e/organization/fixture-overview.json'), 'utf8'));
const chart = fixture('organization-chart.json');

const agent = { runtime: null, runtimes: [], route: 'unavailable', open: false, openingRequest: null, setOpen: () => undefined, start: () => undefined, withdraw: () => undefined };

vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => {
  const isScreenOnShow = () => true;
  return { useIsScreenOnShow: () => isScreenOnShow };
});
vi.mock('@/entities/vault-session', async (original) => ({
  ...(await original<typeof import('@/entities/vault-session')>()),
  useDataSourceMode: () => 'local',
  useVaultSessionIdentityScope: () => 'customer',
  useVaultIdentityScope: () => 'customer',
  useLocalVaultState: () => ({ handle: { name: 'customer' }, status: 'loaded', manifest: { docs: [] } }),
  useLocalVaultActions: () => ({ markSelfWrite: () => undefined, unmarkSelfWrite: () => undefined }),
}));
vi.mock('@/shared/lib/vault-folder/folder-contents', async (original) => ({
  ...(await original<typeof import('@/shared/lib/vault-folder/folder-contents')>()),
  isOrganizationFolder: () => true,
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (original) => ({
  ...(await original<typeof import('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime')>()),
  getTauriVaultRootPath: () => '/work/customer',
}));
vi.mock('@/shared/lib/agent-chat/open-where-waiting', async (original) => ({ ...(await original<typeof import('@/shared/lib/agent-chat/open-where-waiting')>()), useOpenWhereWaiting: () => undefined }));
const replaceSearch = vi.hoisted(() => vi.fn());
vi.mock('@/shared/lib/navigation/use-replace-search', () => ({ useReplaceSearch: () => replaceSearch }));
vi.mock('@/shared/ui/routing/link', () => ({ Link: ({ children }: { children: unknown }) => children }));
vi.mock('@/widgets/agent-talk-panel', async (original) => ({ ...(await original<typeof import('@/widgets/agent-talk-panel')>()), useOrganizationAgent: () => agent }));
vi.mock('@/widgets/organization-claim', async (original) => ({
  ...(await original<typeof import('@/widgets/organization-claim')>()),
  AddByHandLink: () => null,
  WaitingSourceRows: () => null,
  useAddSources: () => ({ sources: { over: false, scope: 'customer', droppedNoteVault: null }, openAdding: () => undefined, openSource: () => undefined, dialogs: null }),
}));
vi.mock('../model/use-organization-overview', () => ({ todayStamp: () => '2026-11-25', useOrganizationOverview: () => ({ overview, failed: false, readNow: async () => overview }) }));
vi.mock('../model/use-organization-chart', () => ({ useOrganizationChart: () => ({ chart, failed: false, readNow: () => undefined }) }));
vi.mock('../model/use-answer-certainty', () => ({ useAnswerCertainty: () => null }));
const wroteAsApp = vi.hoisted(() => [] as boolean[]);
const ruledAs = vi.hoisted(() => ({ shown: [] as string[] }));
const restoreRefused = vi.hoisted(() => ({ with: null as string | null }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-organization', async (original) => {
  const { wroteInApp } = await import('@/shared/lib/edit-provenance/app-write-windows');
  const write = (root: string, slug: string) => Promise.resolve(void wroteAsApp.push(wroteInApp(root, Date.now(), slug) && !wroteInApp(root, Date.now(), 'organization/another')));
  return { ...(await original<object>()), nativeOrganizationRule: (root: string, { slug, shown }: { slug: string; shown: string[] }) => write(root, slug).then(() => { ruledAs.shown = shown; return { claims: ['b', 'b2', 'c'], on: '2026-11-25' }; }), nativeOrganizationRestore: (root: string, slug: string) => (restoreRefused.with ? Promise.reject(restoreRefused.with) : write(root, slug)) };
});
vi.mock('./OrganizationMeeting', () => ({ OrganizationMeeting: ({ room }: { room: string[] }) => <p data-testid="room">{room.join(',')}</p> }));
vi.mock('./OrganizationDetail', () => ({ OrganizationDetail: ({ document, onRule, onRecordOutcome }: { document: { slug: string }; onRule: (relation: object, answer: object) => void; onRecordOutcome: () => void }) => (
    <p data-testid="detail" onContextMenu={onRecordOutcome} onDoubleClick={() => onRule({ says: 'in', answers: [{ answer: 'a', to: null, standing: true, claimIds: ['a'] }, { answer: 'b', to: null, standing: true, claimIds: ['b', 'b2'] }, { answer: 'c', to: null, standing: false, claimIds: ['c'] }] }, { answer: 'a', to: null })}>{document.slug}</p>
  ) }));

import { OrganizationPage } from './OrganizationPage';

// The toasts outlive the page: one left standing would offer the next case its Undo for ten seconds.
// jsdom lays nothing out, so it has no such method.
Element.prototype.scrollIntoView = () => undefined;

afterEach(() => {
  cleanup();
  toast.dismiss();
  wroteAsApp.length = 0;
  restoreRefused.with = null;
});

const visit = (search = {}) => render(<IntlProvider locale="en" messages={en}><ToastProvider><OrganizationPage search={search} /></ToastProvider></IntlProvider>);
const page = () => screen.getByTestId('organization').dataset;

it('comes back by the plain menu address to the view, the chip and the row that were chosen', () => {
  const first = visit({ view: 'list' });
  fireEvent.click(screen.getByTestId('organization-everything'));
  const rows = screen.getAllByRole('option');
  fireEvent.click(rows[rows.length - 1]);
  const detail = screen.getByTestId('detail').textContent;
  first.unmount();
  visit();
  expect(page().organizationView).toBe('list');
  expect(page().organizationSelection).toBe('everything');
  expect(screen.getByTestId('detail').textContent).toBe(detail);
});

it('comes back to a meeting with its room, and writes the room into the address for the next tick', () => {
  visit({ view: 'meeting', room: 'organization/roles/a,organization/roles/b' }).unmount();
  replaceSearch.mockClear();
  visit();
  expect(screen.getByTestId('room').textContent).toBe('organization/roles/a,organization/roles/b');
  const update = replaceSearch.mock.calls.at(-1)![0] as (previous: object) => object;
  expect(update({})).toEqual({ view: 'meeting', room: 'organization/roles/a,organization/roles/b' });
});

it('comes back to the seat pressed on the org chart', () => {
  const first = visit({ view: 'chart' });
  fireEvent.click(document.querySelector<HTMLElement>('[data-testid="organization-chart-seat-press"]')!);
  const pressed = screen.getByTestId('organization-chart').dataset.chartPressed;
  expect(pressed).toBeDefined();
  first.unmount();
  visit();
  expect(screen.getByTestId('organization-chart').dataset.chartPressed).toBe(pressed);
});

it('opens the document an address names over the row left', () => {
  const first = visit({ view: 'list' });
  first.unmount();
  const slug = overview.documents.at(-1).slug;
  visit({ view: 'list', document: slug });
  expect(screen.getByTestId('detail').textContent).toBe(slug);
  expect(page().organizationSelection).toBe('everything');
});

it("rules an answer out and back as the app's own writes, so neither is announced as changed from outside", async () => {
  visit({ view: 'list', document: overview.documents[0].slug });
  fireEvent.doubleClick(screen.getByTestId('detail'));
  fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(wroteAsApp).toEqual([true, true]));
});

it('rules with every claim of the relation it shows, and counts the answers that were marked', async () => {
  visit({ view: 'list', document: overview.documents[0].slug });
  fireEvent.doubleClick(screen.getByTestId('detail'));
  // `c` did not stand, and would have once `b` was gone.
  expect(await screen.findByText('Ruled out the other 2 answers')).toBeInTheDocument();
  expect(ruledAs.shown).toEqual(['a', 'b', 'b2', 'c']);
});

it('says that nothing was undone when a claim of the ruling is no longer as it left it', async () => {
  restoreRefused.with = 'organization-hand-changed-since: organization/roles/lead.md';
  visit({ view: 'list', document: overview.documents[0].slug });
  fireEvent.doubleClick(screen.getByTestId('detail'));
  fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
  expect(await screen.findByText('The file was changed since, so nothing was undone.')).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull());
});

it('names the file it could not read on the chart, and never calls work held by no one when its holder is that file', () => {
  const lead = 'organization/roles/claims-lead';
  const before = overview.problems;
  overview.problems = [
    { where: lead, code: 'unreadable', detail: 'the properties do not close' },
    { where: 'organization/decisions/vendor-choice claim 1', code: 'target-missing', detail: lead },
  ];
  const first = visit({ view: 'chart' });
  expect(screen.getByTestId('organization-unread-files').textContent).toContain('claims-lead.md');
  const tray = (name: string) => screen.getByRole('group', { name }).textContent;
  expect(tray('Held by no one')).not.toContain('Vendor choice');
  expect(tray('Held by no one')).toContain('Ledger');
  expect(tray("Holder's file could not be read")).toContain('Vendor choice');
  first.unmount();
  visit({ view: 'list' });
  expect(screen.getByTestId('organization-unread-files').textContent).toContain('claims-lead.md');
  expect(screen.getByTestId('organization-set-aside').textContent).toContain('2');
  overview.problems = before;
});

it('leaves the set-aside records once none is left, and names them by their document', () => {
  const before = overview.problems;
  overview.problems = [{ where: 'organization/decisions/vendor-choice claim 2', code: 'target-missing', detail: 'x' }];
  const first = visit({ view: 'list' });
  fireEvent.click(screen.getByTestId('organization-set-aside'));
  expect(screen.getByText('Vendor choice · statement 2')).toBeInTheDocument();
  first.unmount();
  overview.problems = [];
  visit({ view: 'list' });
  expect(screen.queryByTestId('organization-set-aside')).toBeNull();
  expect(screen.queryByTestId('organization-list-heading')).toBeNull();
  expect(screen.getByTestId('organization-work')).toHaveAttribute('aria-pressed', 'true');
  overview.problems = before;
});

it('keeps the form of a promise with what was typed when a new read moves the detail to another document', () => {
  const page = visit({ view: 'list' });
  fireEvent.click(screen.getByTestId('organization-everything'));
  const promise = overview.documents.find(({ type }: { type: string }) => type === 'commitment').title;
  fireEvent.click(screen.getAllByRole('option').find((row) => row.textContent?.includes(promise))!);
  const detail = screen.getByTestId('detail').textContent;
  fireEvent.contextMenu(screen.getByTestId('detail'));
  fireEvent.change(screen.getByTestId('close-promise-sentence'), { target: { value: 'The key arrived.' } });
  fireEvent.click(screen.getAllByRole('option', { hidden: true })[0]);
  expect(screen.getByTestId('detail').textContent).not.toBe(detail);
  expect(screen.getByRole('dialog').textContent).toContain(promise);
  expect(screen.getByTestId('close-promise-sentence')).toHaveProperty('value', 'The key arrived.');
  page.unmount();
});
