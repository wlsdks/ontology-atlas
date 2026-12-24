import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import { ToastProvider } from '@/shared/ui';

const FIXTURES = join(__dirname, '../../../../src-tauri/crates/organization-documents/tests/fixtures');
const fixture = (name: string) => JSON.parse(readFileSync(join(FIXTURES, name), 'utf8'));
const measures = fixture('organization-measures.json');

const agent = { runtime: null, runtimes: [], route: 'unavailable', open: false, openingRequest: null, setOpen: () => undefined, start: () => undefined, withdraw: () => undefined };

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
vi.mock('@/shared/ui/routing/link', () => ({ Link: ({ children }: { children: unknown }) => children }));
const replaceSearch = vi.hoisted(() => vi.fn());
vi.mock('@/shared/lib/navigation/use-replace-search', () => ({ useReplaceSearch: () => replaceSearch }));
vi.mock('../model/use-measures-read', () => ({ useMeasuresRead: () => ({ value: measures, failed: false, failedReason: null, staleAfterFailure: false, retry: () => undefined, reread: async () => null }) }));
vi.mock('../model/use-find-measures', () => ({
  useFindMeasures: () => ({ agent, dockReady: false, connecting: false, finding: false, running: false, arrival: null, press: () => undefined, dock: {} }),
}));

import { measureKey } from '../model/measure-selection';
import { MeasuresPage } from './MeasuresPage';

const visit = (search = {}) => render(<IntlProvider locale="en" messages={en}><ToastProvider><MeasuresPage search={search} /></ToastProvider></IntlProvider>);
const shown = () => screen.getByTestId('measures').dataset.measuresSelected;

it('comes back to the measure that was chosen, by whichever way the person returns', () => {
  const first = visit();
  const rows = screen.getAllByTestId('measure-row');
  fireEvent.click(rows[rows.length - 1]);
  const chosen = shown();
  expect(chosen).not.toBe(rows[0].dataset.key);
  fireEvent.click(screen.getAllByTestId('measure-value-row')[0]);
  first.unmount();
  visit();
  expect(shown()).toBe(chosen);
  expect(screen.getAllByTestId('measure-value-row')[0]).toHaveAttribute('aria-pressed', 'true');
});

it('opens the measure an address names over the one left, and drops it from the address', () => {
  const goal = measures.goals[0];
  const first = visit();
  fireEvent.click(screen.getAllByTestId('measure-row').at(-1)!);
  first.unmount();
  visit({ goal: goal.slug, measure: goal.measures[0].name });
  expect(shown()).toBe(measureKey(goal.slug, goal.measures[0].name));
  expect(replaceSearch).toHaveBeenCalled();
});
