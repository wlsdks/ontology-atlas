import { cleanup, fireEvent, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import { endingLosesWords, hasUnsavedText } from '@/shared/lib/navigation/unsaved-text';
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
const agent = vi.hoisted(() => ({ route: 'copy', runtime: null as { id: string } | null, start: vi.fn() }));
vi.mock('../model/use-unknowns-agent', () => ({
  useUnknownsAgent: () => ({
    route: agent.route, runtime: agent.runtime, runtimes: [], setRuntimeId: vi.fn(), mcpServers: [],
    open: false, setOpen: vi.fn(), openingRequest: null, start: agent.start, withdraw: vi.fn(),
  }),
}));
vi.mock('./UnknownsAgentDock', () => ({ UnknownsAgentDock: () => null }));

const { UnknownsPage } = await import('./UnknownsPage');

// jsdom lays nothing out; the list's scroll to its selected row only needs to exist.
Element.prototype.scrollIntoView = function scrollIntoView() {};

const QUESTIONS: RecordedUnknown[] = [
  { slug: 'capabilities/invoice', line: 14, statement: 'Does a refund reissue the invoice?', state: 'question', paths: [] },
  { slug: 'capabilities/checkout', line: 9, statement: 'Who owns the currency table?', state: 'question', paths: [] },
];

const UNREAD: RecordedUnknown[] = [
  { slug: 'capabilities/invoice', line: 20, statement: 'The retry count was not traced.', state: 'unread', paths: [] },
  { slug: 'capabilities/invoice', line: 21, statement: 'The rounding rule was not traced.', state: 'unread', paths: [] },
];

/** One open folder keeps one handle while the person moves between screens. */
const handles = new Map<string, ReturnType<typeof createTauriVaultHandle>>();

async function openUnknowns(root: string, rows: RecordedUnknown[] = QUESTIONS) {
  bridge.invoke.mockImplementation(async (command: string) => {
    if (command === 'recorded_unknowns') return { rows, documentsRead: 2, documentsUnreadable: 0 };
    return null;
  });
  const handle = handles.get(root) ?? createTauriVaultHandle(root);
  handles.set(root, handle);
  const manifest = { docs: [], tree: [], backlinks: {}, backlinkSources: {} };
  await renderInAppRouter(
    <IntlProvider locale="en" messages={enMessages} timeZone="UTC">
      <ToastProvider notificationsLabel="Notifications">
        <TooltipProvider>
          <FixedLocalVault vault={{ status: 'loaded', handle, manifest: manifest as never, example: false, fileHandles: new Map() }}>
            <UnknownsPage frame={{ title: 'Review', tabs: null, hidden: false }} />
          </FixedLocalVault>
        </TooltipProvider>
      </ToastProvider>
    </IntlProvider>,
    { address: '/en/changes/' },
  );
  await screen.findByTestId('unknowns-list');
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

it('keeps a half-written answer for a person who leaves the screen and comes back, so leaving asks nothing', async () => {
  await openUnknowns('/vault/two');
  select(QUESTIONS[0].statement);
  fireEvent.change(answerField(), { target: { value: 'Yes, as a credit note.' } });
  expect(hasUnsavedText()).toBe(false);
  cleanup();
  expect(endingLosesWords(), 'quitting would lose it, so quitting asks').toBe(true);
  await openUnknowns('/vault/two');
  select(QUESTIONS[0].statement);
  expect(answerField()).toHaveValue('Yes, as a credit note.');
  fireEvent.change(answerField(), { target: { value: ' ' } });
  expect(endingLosesWords()).toBe(false);
});

const shownQuestion = () => screen.getByTestId('unknowns-detail-statement');

it('opens on what a person decides, and on the row the person chose when they come back', async () => {
  await openUnknowns('/vault/three', [...UNREAD, ...QUESTIONS]);
  expect(shownQuestion()).toHaveTextContent(QUESTIONS[0].statement);
  select(UNREAD[1].statement);
  cleanup();
  await openUnknowns('/vault/three', [...UNREAD, ...QUESTIONS]);
  expect(shownQuestion()).toHaveTextContent(UNREAD[1].statement);
  expect(screen.getByTestId('unknowns')).toHaveAttribute('data-unknowns-figure', 'unread');
  cleanup();
  // The chosen row was answered elsewhere, so the list's own first stands again.
  await openUnknowns('/vault/three', [UNREAD[0], ...QUESTIONS]);
  expect(shownQuestion()).toHaveTextContent(QUESTIONS[0].statement);
});

it('keeps an empty figure the person opened, and says it holds nothing', async () => {
  await openUnknowns('/vault/four', QUESTIONS);
  fireEvent.click(screen.getByTestId('unknowns-figure-needsRun'));
  cleanup();
  await openUnknowns('/vault/four', QUESTIONS);
  expect(screen.getByTestId('unknowns-figure-empty')).toHaveTextContent('No line is under Needs a run now.');
});

it('goes to a domain\'s first line from the menu of what is not checked', async () => {
  await openUnknowns('/vault/five', [...QUESTIONS, ...UNREAD]);
  fireEvent.click(screen.getByTestId('unknowns-figure-unread'));
  const domain = await screen.findByRole('menuitem', { name: /No domain/ });
  expect(domain).toHaveTextContent('2');
  fireEvent.click(domain);
  expect(shownQuestion()).toHaveTextContent(UNREAD[0].statement);
});

it('sends only the open line when the person checks it from its detail', async () => {
  agent.route = 'agent';
  agent.runtime = { id: 'claude-acp' };
  await openUnknowns('/vault/six', [...QUESTIONS, ...UNREAD]);
  expect(screen.queryByTestId('unknowns-check-line')).toBeNull();
  select(UNREAD[1].statement);
  fireEvent.click(screen.getByTestId('unknowns-check-line'));
  expect(agent.start).toHaveBeenCalledTimes(1);
  const [kind, request] = agent.start.mock.calls[0] as [string, string];
  expect(kind).toBe('settle');
  expect(request).toContain(UNREAD[1].statement);
  expect(request).not.toContain(UNREAD[0].statement);
  agent.route = 'copy';
  agent.runtime = null;
});

it('offers no check on a line while no agent can take it', async () => {
  await openUnknowns('/vault/seven', [...QUESTIONS, ...UNREAD]);
  select(UNREAD[1].statement);
  expect(screen.getByTestId('unknowns-detail-next')).toBeInTheDocument();
  expect(screen.queryByTestId('unknowns-check-line')).toBeNull();
});
