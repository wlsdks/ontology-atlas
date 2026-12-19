import { fireEvent, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import { hasUnsavedText } from '@/shared/lib/navigation/unsaved-text';
import { ToastProvider, TooltipProvider } from '@/shared/ui';
import type { RecordedUnknown } from '@/shared/lib/vault-folder/native-vault/tauri-recorded-unknowns';
import { createTauriVaultHandle } from '@/shared/lib/vault-folder/native-vault/tauri-vault-handle';
import { renderInAppRouter } from '@/tests/helpers/app-router';
import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';
import enMessages from '../../../../messages/en.json';

const bridge = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  invoke: bridge.invoke,
  isTauri: () => true,
}));
vi.mock('../model/use-unknowns-agent', () => ({
  useUnknownsAgent: () => ({
    route: 'copy', runtime: null, runtimes: [], setRuntimeId: vi.fn(), mcpServers: [],
    open: false, setOpen: vi.fn(), openingRequest: null, start: vi.fn(), withdraw: vi.fn(),
  }),
}));

const { UnknownsPage } = await import('./UnknownsPage');

// jsdom lays nothing out; the list's scroll to its selected row only needs to exist.
Element.prototype.scrollIntoView = function scrollIntoView() {};

const QUESTIONS: RecordedUnknown[] = [
  { slug: 'capabilities/invoice', line: 14, statement: 'Does a refund reissue the invoice?', state: 'question', paths: [] },
  { slug: 'capabilities/checkout', line: 9, statement: 'Who owns the currency table?', state: 'question', paths: [] },
];

async function openUnknowns(root: string) {
  bridge.invoke.mockImplementation(async (command: string) => {
    if (command === 'recorded_unknowns') return { rows: QUESTIONS, documentsRead: 2, documentsUnreadable: 0 };
    return null;
  });
  const manifest = { docs: [], tree: [], backlinks: {}, backlinkSources: {} };
  await renderInAppRouter(
    <IntlProvider locale="en" messages={enMessages} timeZone="UTC">
      <ToastProvider notificationsLabel="Notifications">
        <TooltipProvider>
          <FixedLocalVault vault={{ status: 'loaded', handle: createTauriVaultHandle(root), manifest: manifest as never, example: false, fileHandles: new Map() }}>
            <UnknownsPage frame={{ title: 'Review', tabs: null, hidden: false }} />
          </FixedLocalVault>
        </TooltipProvider>
      </ToastProvider>
    </IntlProvider>,
    { address: '/en/changes/' },
  );
  await screen.findByTestId('unknowns-answer');
}

const answerField = () => screen.getByTestId('unknowns-answer');
const select = (statement: string) => {
  const row = screen.getAllByText(statement).map((node) => node.closest('[role="option"], button')).find(Boolean) as HTMLElement;
  fireEvent.click(row);
};

it('holds each half-written answer while the person answers another question', async () => {
  await openUnknowns('/vault/one');
  select(QUESTIONS[0].statement);
  fireEvent.change(answerField(), { target: { value: 'Yes, as a credit note.' } });
  select(QUESTIONS[1].statement);
  expect(answerField()).toHaveValue('');
  fireEvent.change(answerField(), { target: { value: 'P' } });
  select(QUESTIONS[0].statement);
  expect(answerField()).toHaveValue('Yes, as a credit note.');
  select(QUESTIONS[1].statement);
  expect(answerField()).toHaveValue('P');
});

it('counts a half-written answer as unsaved also while another question is on show', async () => {
  await openUnknowns('/vault/two');
  select(QUESTIONS[0].statement);
  expect(hasUnsavedText()).toBe(false);
  fireEvent.change(answerField(), { target: { value: 'Yes, as a credit note.' } });
  select(QUESTIONS[1].statement);
  expect(hasUnsavedText()).toBe(true);
  select(QUESTIONS[0].statement);
  fireEvent.change(answerField(), { target: { value: '' } });
  expect(hasUnsavedText()).toBe(false);
});
