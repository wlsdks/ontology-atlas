import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { useState, type ComponentProps } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { AgentSetupCard, forgetSheetRequest } from '@/features/agent-setup';
import { useSheetRequested } from '@/features/agent-setup/model/sheet-request';
import { useAgentSetup, type AgentSetupDeps } from '@/features/agent-setup/model/use-agent-setup';

import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import { AGENTS_PAGE_SELECTION_KEY } from '@/shared/lib/agent-chat/agents-page-selection';
import { readArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';

import en from '../../../../../messages/en.json';
import { MapStartSurface } from './MapStartSurface';

/** The start page beside a dock that opens and shuts, with nothing on this computer that answers yet. */

const navigate = vi.hoisted(() => vi.fn());
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => navigate,
}));
vi.mock('../../model/use-organization-offer', () => ({ useOrganizationOffer: () => null }));
vi.mock('@/shared/lib/open-vault/tauri-open-vault-tree-facts', () => ({ readProjectOutline: async () => ({ folders: [] }) }));

const plan = {
  runtimeId: 'claude-acp',
  facts: { program: false, runtime: 'found', signIn: 'signed-out', atlasInstalled: false, removes: { program: false, node: false, signIn: 'none' }, pastChats: false },
  steps: [{ kind: 'cli', version: '2.1.237', size: null, commands: ['npm install'] }, { kind: 'sign-in', version: null, size: null, commands: ['claude auth login'] }],
  downloadBytes: null, diskBytes: null, running: false, signingIn: false, progress: null, lastFailure: null,
} as const;
let deps: AgentSetupDeps;
/** Ends what a test left running, which the page would go on telling of. */
let endWork: (() => void)[] = [];
const untilTheEnd = <T,>(value: T) => new Promise<T>((resolve) => { endWork.push(() => resolve(value)); });
beforeEach(() => {
  navigate.mockReset();
  opened = 0;
  deps = {
    plan: async () => structuredClone(plan) as never, run: () => untilTheEnd(undefined), stop: async () => undefined,
    signIn: () => untilTheEnd(false), stopSignIn: async () => undefined, remove: async () => ({ nodeKept: null, chatsEnded: false }), signOut: async () => ({ nodeKept: null, chatsEnded: false }),
    signInState: async () => 'waiting', listen: async () => () => undefined,
  };
});
afterEach(async () => {
  forgetSheetRequest();
  await act(async () => {
    for (const end of endWork) end();
    endWork = [];
  });
});

let setDockOpen: (open: boolean) => void;
let opened = 0;
/** `answering`: a key answers in the dock, which then shows its chat and no setup card. */
function MapWithDock({ answering = null, open = false }: { answering?: 'anthropic' | null; open?: boolean }) {
  const [dock, setDock] = useState(open);
  // eslint-disable-next-line react-hooks/globals -- the test presses from outside React
  setDockOpen = setDock;
  const props = {
    vault: { manifest: null, handle: { name: 'shop' } }, placeRoot: '/work/shop/atlas', firstMapRun: null, agentOpeningRequest: null,
    acpRuntime: null, acpRuntimesPending: false, inAppTurnRunning: false, onCreateByHand: () => undefined, onChooseFolder: () => undefined,
    orchestration: { analyzePrompt: 'Build', agentChatUsesRuntime: true, sendAnalyzeToAgent: () => undefined, openVaultAgent: () => { opened += 1; setDock(true); }, agentDockOpen: dock, hasEntered: dock, directProvider: answering },
  } as unknown as ComponentProps<typeof MapStartSurface>;
  return (
    <IntlProvider locale="en" messages={en}>
      <MapStartSurface {...props} />
      {dock && !answering ? <AgentSetupCard runtimeId="claude-acp" opensOnRequest deps={deps} /> : null}
    </IntlProvider>
  );
}
const settle = () => act(async () => { await new Promise((resolve) => { queueMicrotask(() => resolve(null)); }); });

it('opens the sheet with the first press, and not again when the dock is opened later', async () => {
  render(<MapWithDock />);
  fireEvent.click(screen.getByTestId('map-start-set-up'));
  expect(await screen.findByTestId('agent-setup-sheet')).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('agent-setup-cancel'));
  act(() => setDockOpen(false));
  expect(screen.getByTestId('map-start')).toHaveAttribute('data-stage', 'no-agent');
  act(() => setDockOpen(true));
  await settle();
  expect(screen.getByTestId('agent-setup-card')).toHaveAttribute('data-setup-phase', 'offer');
  expect(screen.queryByTestId('agent-setup-sheet')).toBeNull();
});

it('takes the asked-for sheet back when the dock shuts before the card could open it', async () => {
  let answer!: () => void;
  deps.plan = () => new Promise((resolve) => { answer = () => resolve(structuredClone(plan) as never); });
  render(<MapWithDock />);
  fireEvent.click(screen.getByTestId('map-start-set-up'));
  await settle();
  act(() => setDockOpen(false));
  render(<AgentSetupCard runtimeId="claude-acp" opensOnRequest deps={deps} />, { wrapper: ({ children }) => <IntlProvider locale="en" messages={en}>{children}</IntlProvider> });
  await settle();
  await act(async () => answer());
  expect(screen.getByTestId('agent-setup-card')).toHaveAttribute('data-setup-phase', 'offer');
  expect(screen.queryByTestId('agent-setup-sheet')).toBeNull();
});

it.each([
  ['installing', en.mapStart.underWay.installing],
  ['signIn', en.mapStart.underWay.signIn],
] as const)('says what runs with the dock shut (%s), and shows the dock without a sheet', async (what, words) => {
  const setup = renderHook(() => useAgentSetup('claude-acp', { deps }));
  await settle();
  act(() => (what === 'installing' ? setup.result.current.install() : setup.result.current.signIn('plan')));
  setup.unmount();
  render(<MapWithDock />);
  expect(screen.getByTestId('map-start-body')).toHaveTextContent(words);
  fireEvent.click(screen.getByTestId('map-start-show-setup'));
  await settle();
  expect(screen.getByTestId('agent-setup-card')).toBeInTheDocument();
  expect(screen.queryByTestId('agent-setup-sheet')).toBeNull();
  expect(screen.getByTestId('map-start-body')).toHaveTextContent(en.mapStart.settingUp);
});

const requested = () => renderHook(() => useSheetRequested('claude-acp')).result.current;

it.each([true, false])('with a key answering in the dock (open: %s), sets Claude up on Agent setup, never in that chat', (open) => {
  const view = render(<MapWithDock answering="anthropic" open={open} />);
  expect(screen.getByTestId('map-start')).toHaveAttribute('data-stage', 'no-agent');
  fireEvent.click(screen.getByTestId('map-start-set-up'));
  expect(navigate).toHaveBeenCalledExactlyOnceWith(AGENTS_CHAT_ADDRESS);
  expect(readArrivalMemory(AGENTS_PAGE_SELECTION_KEY)).toBe('claude-acp');
  expect(opened).toBe(0);
  view.unmount();
  expect(requested(), 'the page it leads to opens the sheet').toBe(true);
});

it('with a key answering in the dock, says what runs and leads to where it shows', async () => {
  const setup = renderHook(() => useAgentSetup('claude-acp', { deps }));
  await settle();
  act(() => setup.result.current.signIn('plan'));
  render(<MapWithDock answering="anthropic" open />);
  expect(screen.getByTestId('map-start-body')).toHaveTextContent(en.mapStart.underWay.signIn);
  fireEvent.click(screen.getByTestId('map-start-show-setup'));
  expect(navigate).toHaveBeenCalledExactlyOnceWith(AGENTS_CHAT_ADDRESS);
  expect(requested()).toBe(false);
});
