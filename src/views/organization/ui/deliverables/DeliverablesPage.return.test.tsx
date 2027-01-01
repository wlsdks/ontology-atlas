import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import { ToastProvider } from '@/shared/ui';

const FIXTURES = join(__dirname, '../../../../../src-tauri/crates/organization-documents/tests/fixtures');
const fixture = (name: string) => JSON.parse(readFileSync(join(FIXTURES, name), 'utf8'));
const items = fixture('deliverables.json').items as { path: string }[];
const documents = new Map(['2026-11-25-weekly', '2026-11-22-field-note', '2026-11-20-scope'].map((name) => [`deliverables/${name}.md`, fixture(`deliverable-${name}.json`)]));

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
vi.mock('@tanstack/react-router', async (original) => ({ ...(await original<typeof import('@tanstack/react-router')>()), useNavigate: () => () => undefined }));
vi.mock('@/shared/ui/routing/link', () => ({ Link: ({ children }: { children: unknown }) => children }));
vi.mock('@/widgets/agent-talk-panel', async (original) => ({ ...(await original<typeof import('@/widgets/agent-talk-panel')>()), useOrganizationAgent: () => agent }));
vi.mock('../../model/use-organization-folder-open', () => ({ useOrganizationFolderOpen: () => 'organization' }));
vi.mock('../../model/use-organization-overview', () => ({
  todayStamp: () => '2026-11-25',
  useOrganizationOverview: () => ({ overview: { documents: [{ slug: 'organization/roles/a', relations: [] }], problems: [] }, failed: false, readNow: async () => null }),
}));
vi.mock('../../model/use-organization-report', () => ({ useOrganizationReport: () => ({ report: null, failed: false, readNow: async () => null }) }));
const read = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('../../model/deliverables/use-deliverables', () => ({ useDeliverables: () => ({ read: read.current, failed: false, failedReason: null, readNow: async () => null }) }));

import { DeliverablesPage } from './DeliverablesPage';

const visit = () => render(<IntlProvider locale="en" messages={en}><ToastProvider><DeliverablesPage /></ToastProvider></IntlProvider>);
const selected = () => screen.getByTestId('deliverables').dataset.deliverablesSelected;

it('comes back to the document and the pressed line, also while the list is still being read', () => {
  const listed = { rootPath: '/work/customer', items, documents };
  read.current = listed;
  const first = visit();
  const row = screen.getAllByTestId('deliverable-row').find((one) => one.dataset.problem === undefined)!;
  fireEvent.click(row);
  fireEvent.click(screen.getAllByTestId('deliverable-line')[0]);
  expect(screen.getAllByTestId('deliverable-line-panel').length).toBeGreaterThan(0);
  first.unmount();
  read.current = null;
  const second = visit();
  expect(selected()).toBe(row.dataset.path);
  second.unmount();
  read.current = listed;
  visit();
  expect(selected()).toBe(row.dataset.path);
  expect(screen.getAllByTestId('deliverable-line-panel').length).toBeGreaterThan(0);
});

it('says beside the greyed Ask to fix the form what it waits for', () => {
  read.current = { rootPath: '/work/customer', items, documents };
  visit();
  fireEvent.click(screen.getAllByTestId('deliverable-row').find((one) => one.dataset.problem !== undefined)!);
  const ask = screen.getAllByTestId('deliverable-fix-shape')[0];
  expect(ask).toHaveProperty('disabled', true);
  expect(document.getElementById(ask.getAttribute('aria-describedby')!)?.textContent).toBe('Connect a coding agent');
});

it('marks the line that holds the copy back even when nothing is cited on it, and the copy button goes there', () => {
  const path = 'deliverables/2026-11-25-weekly.md';
  const weekly = structuredClone(documents.get(path)) as { sections: { lines: Record<string, unknown>[] }[] };
  for (const section of weekly.sections) section.lines = [];
  weekly.sections[0].lines = [{ text: 'Share the sample report.', mark: null, cites: [], numbersNotFound: [], carriesSpeakerWords: true }];
  read.current = { rootPath: '/work/customer', items, documents: new Map([...documents, [path, weekly]]) };
  visit();
  fireEvent.click(screen.getAllByTestId('deliverable-row').find((one) => one.dataset.path === path)!);
  const line = screen.getByTestId('deliverable-line-plain');
  expect(line.dataset.flagged).toBe('true');
  expect(line.textContent).toContain(en.organization.deliverables.speakerWords);
  fireEvent.click(screen.getByTestId('deliverable-copy'));
  expect(document.activeElement).toBe(line);
});

it('says that the open document left the folder when it shows where things stand instead', async () => {
  read.current = { rootPath: '/work/customer', items, documents };
  const screenThen = visit();
  const row = screen.getAllByTestId('deliverable-row').find((one) => one.dataset.problem === undefined)!;
  fireEvent.click(row);
  read.current = { rootPath: '/work/customer', items: items.filter((item) => item.path !== row.dataset.path), documents };
  screenThen.rerender(<IntlProvider locale="en" messages={en}><ToastProvider><DeliverablesPage /></ToastProvider></IntlProvider>);
  expect(selected()).toBe('report');
  expect(await screen.findByText(/is no longer in deliverables\//)).toBeTruthy();
});
