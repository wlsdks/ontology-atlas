import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import { ToastProvider } from '@/shared/ui';
import type { OrganizationMapDocument } from '@/widgets/organization-map';

const { LEAD, LEDGER, CLAIMS, problems } = vi.hoisted(() => {
  const doc = (slug: string, type: string, title: string) => ({ slug, type, title, x: 0, y: 0, home: null, notKnown: [], pastDue: false, degree: 0 }) as unknown as OrganizationMapDocument;
  return {
    problems: [] as object[],
    LEAD: doc('organization/roles/lead', 'role', 'Claims team lead'),
    LEDGER: { ...doc('organization/systems/ledger', 'system', 'Ledger'), notKnown: ['owned_by'] },
    CLAIMS: doc('organization/goals/claims', 'goal', 'Settle claims'),
  };
});

vi.mock('@/entities/vault-session', async (original) => ({
  ...(await original<object>()),
  useDataSourceMode: () => 'local',
  useVaultSessionIdentityScope: () => 'customer',
  useLocalVaultState: () => ({ handle: { name: 'customer' }, status: 'loaded', manifest: { docs: [] } }),
  useLocalVaultActions: () => ({}),
}));
vi.mock('@/shared/lib/vault-folder/folder-contents', async (original) => ({ ...(await original<object>()), isOrganizationFolder: () => true }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (original) => ({ ...(await original<object>()), getTauriVaultRootPath: () => '/work/customer' }));
vi.mock('@/shared/ui/layout/folder-crumb', () => ({ useFolderCrumb: () => null }));
vi.mock('@/shared/ui/routing/link', () => ({ Link: ({ children }: { children: unknown }) => children }));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-organization', async (original) => ({
  ...(await original<object>()),
  nativeOrganizationRelationChoices: (from: string, to: string) => Promise.resolve(from === 'system' && to === 'role' ? ['owned_by'] : []),
  nativeOrganizationMapFind: (query: string, documents: readonly OrganizationMapDocument[]) => Promise.resolve(documents.filter((document) => document.title.toLowerCase().includes(query))),
}));
vi.mock('../model/use-organization-map-read', async (original) => {
  const value = { map: { documents: [LEAD, LEDGER, CLAIMS], links: [] }, details: new Map(), problems };
  const read = { value, failed: false, retry: () => undefined, reread: async () => undefined };
  return { ...(await original<object>()), useOrganizationMapRead: () => read };
});
vi.mock('@/widgets/organization-map', async (original) => ({
  ...(await original<object>()),
  OrganizationMap: ({ documents, onSelect }: { documents: OrganizationMapDocument[]; onSelect: (slug: string) => void }) => documents.map((document) => (
    <button key={document.slug} type="button" onClick={() => onSelect(document.slug)}>{`node ${document.title}${document.notKnown.length > 0 ? ' ?' : ''}`}</button>
  )),
}));

import { OrganizationMapPage } from './OrganizationMapPage';

const findAndChoose = async (query: string) => {
  const find = screen.getByTestId('organization-map-find');
  fireEvent.change(find, { target: { value: query } });
  fireEvent.click(await screen.findByTestId('organization-map-find-row'));
};

it('joins the relation being drawn to the document chosen in Find, and keeps drawing when that one cannot be joined', async () => {
  render(<IntlProvider locale="en" messages={en}><ToastProvider><OrganizationMapPage /></ToastProvider></IntlProvider>);
  fireEvent.click(await screen.findByText('node Ledger ?'));
  // The list folds beside an open panel in a window this narrow.
  fireEvent.click(screen.getByTestId('organization-map-show-list'));
  fireEvent.click(screen.getByTestId('organization-map-draw-relation'));
  expect(screen.getByTestId('organization-map-find').getAttribute('placeholder')).toBe('Connect Ledger to…');
  await findAndChoose('settle');
  expect(screen.getByTestId('organization-map-pick-line').textContent).toContain('Settle claims cannot be connected to Ledger');
  await findAndChoose('ledger');
  expect(screen.getByTestId('organization-map-pick-line')).toBeInTheDocument();
  await findAndChoose('lead');
  expect(screen.getByTestId('organization-map-relation-dialog').textContent).toContain('Connect Ledger and Claims team lead');
});

it.each(['organization-map-draw-relation', 'organization-map-find-way'])('puts the caret in Find when %s asks which document', async (button) => {
  render(<IntlProvider locale="en" messages={en}><ToastProvider><OrganizationMapPage /></ToastProvider></IntlProvider>);
  fireEvent.click(await screen.findByText('node Ledger ?'));
  fireEvent.click(screen.getByTestId(button));
  await vi.waitFor(() => expect(screen.getByTestId('organization-map-find')).toHaveFocus());
});

it('draws no Not known yet mark for an owner whose file could not be read, and says so in the panel', async () => {
  const lost = 'organization/roles/finance';
  problems.push({ where: lost, code: 'unreadable', detail: '' }, { where: `${LEDGER.slug} claim 1`, code: 'target-missing', detail: lost });
  render(<IntlProvider locale="en" messages={en}><ToastProvider><OrganizationMapPage /></ToastProvider></IntlProvider>);
  fireEvent.click(await screen.findByText('node Ledger'));
  expect(screen.getByTestId('organization-map-holder-unread').textContent).toBe("Its holder's file could not be read");
  problems.length = 0;
});
