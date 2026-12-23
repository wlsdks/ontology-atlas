import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import { ToastProvider } from '@/shared/ui';

const FIXTURES = join(__dirname, '../../../../src-tauri/crates/organization-documents/tests/fixtures');
const today = JSON.parse(readFileSync(join(FIXTURES, 'organization-today.json'), 'utf8'));

vi.mock('@/entities/vault-session', async (original) => ({
  ...(await original<typeof import('@/entities/vault-session')>()),
  useDataSourceMode: () => 'local',
  useLocalVaultState: () => ({ handle: { name: 'customer' }, status: 'loaded', manifest: { docs: [] } }),
}));
vi.mock('@/shared/lib/vault-folder/folder-contents', () => ({
  isOrganizationFolder: () => true,
  contentsOfFolder: () => ({ shape: { organizationDocuments: true } }),
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (original) => ({
  ...(await original<typeof import('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime')>()),
  getTauriVaultRootPath: () => '/work/customer',
}));
vi.mock('../model/use-today-read', () => ({ useTodayRead: () => ({ value: today, failed: false, retry: vi.fn(), reread: vi.fn() }) }));
vi.mock('../model/use-claims-read', () => ({ useClaimsRead: () => null }));
vi.mock('../model/use-keep-note', () => ({ useKeepNote: () => vi.fn() }));
vi.mock('./TodaySections', () => ({ AskSection: () => null, CalmDay: () => null, DraftsSection: () => null, NewSection: () => null, UnreadHeadline: () => null }));
vi.mock('./PromisesSection', () => ({ PromisesSection: () => null, SeatLine: () => null }));
vi.mock('./RiskDetail', () => ({ RiskDetail: () => null }));

import { TodayPage } from './TodayPage';

const visit = () => render(<IntlProvider locale="en" messages={en}><ToastProvider><TodayPage /></ToastProvider></IntlProvider>);

it('comes back to the risk that was open', () => {
  const first = visit();
  fireEvent.click(screen.getAllByTestId('today-risk-row')[0]);
  const open = screen.getByTestId('today').dataset.todayOpen;
  expect(open).toBeDefined();
  first.unmount();
  visit();
  expect(screen.getByTestId('today').dataset.todayOpen).toBe(open);
});
