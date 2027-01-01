import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import { ToastProvider } from '@/shared/ui';

const FIXTURES = join(__dirname, '../../../../src-tauri/crates/organization-documents/tests/fixtures');
const fixture = (name: string) => JSON.parse(readFileSync(join(FIXTURES, name), 'utf8'));
const flow = fixture('organization-flow.json');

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
vi.mock('../model/use-flow-read', () => ({ useFlowRead: () => ({ value: flow, failed: false, failedReason: null, staleAfterFailure: false, retry: () => undefined }) }));
vi.mock('../model/use-find-flow', () => ({
  useFindFlow: () => ({ agent, dockReady: false, connecting: false, finding: false, running: false, arrival: null, press: async () => undefined, dock: {} }),
}));
vi.mock('../model/use-text-measure', () => {
  const measure = (text: string) => text.length * 7;
  return { useTextMeasure: () => measure };
});

import { FlowPage } from './FlowPage';

const visit = () => render(<IntlProvider locale="en" messages={en}><ToastProvider><FlowPage /></ToastProvider></IntlProvider>);

// jsdom has no scroller of its own.
Element.prototype.scrollTo = () => undefined;

it('comes back to the process, its pressed step and the columns that were in view', () => {
  const second = flow.processes[1].slug;
  const first = visit();
  fireEvent.click(screen.getAllByTestId('flow-process').find((row) => row.dataset.process === second)!);
  fireEvent.click(screen.getAllByTestId('flow-step')[1]);
  const panel = screen.getByTestId('flow-panel').textContent;
  const pane = screen.getByTestId('flow-pane');
  pane.scrollLeft = 240;
  fireEvent.scroll(pane);
  first.unmount();
  visit();
  expect(screen.getByTestId('flow').dataset.flowProcess).toBe(second);
  expect(screen.getByTestId('flow-panel').textContent).toBe(panel);
  expect(screen.getByTestId('flow-pane').scrollLeft).toBe(240);
});

it('shuts the panel of a step pressed by pointer from wherever the keyboard stands', () => {
  visit();
  if (screen.queryByTestId('flow-panel')) fireEvent.click(screen.getByTestId('flow-panel-close'));
  fireEvent.click(screen.getAllByTestId('flow-step')[0], { detail: 1 });
  expect(screen.getByTestId('flow-panel')).toBeTruthy();
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(screen.queryByTestId('flow-panel')).toBeNull();
});
