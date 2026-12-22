/**
 * The map's dock with the real panel, its keeper and the session over the fake agent: what the person
 * pressed or typed while the agent starts is given back when the map goes. The map around it is not real.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { toast } from 'sonner';
import { afterEach, expect, it, vi } from 'vitest';

import { bridge, resetPanelHarness, waitFor } from '@/tests/helpers/acp-chat-panel-harness';
import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';

vi.mock('@/widgets/analysis-workbench', () => ({ AnalysisWorkbench: ({ conversation }: { conversation: ReactNode }) => conversation }));
vi.mock('@/widgets/vault-agent-panel', () => ({ VaultAgentPanel: () => null }));

import { ToastProvider, TooltipProvider } from '@/shared/ui';
import { AcpChatPanelKeeper } from '@/widgets/acp-chat-panel';
import { keptPanels } from '@/widgets/acp-chat-panel/model/kept-panels';

import { TopologyAgentDock } from './TopologyAgentDock';

type DockProps = ComponentProps<typeof TopologyAgentDock>;
type Request = DockProps['acpRuntimeController']['agentOpeningRequest'];

let ask: (request: Request) => void;
let hideDock: (hidden: boolean) => void;
function MapScreen({ folder, investigates }: { folder: string; investigates: boolean }) {
  const [hidden, setHidden] = useState(false);
  const [request, setRequest] = useState<Request>(null);
  // eslint-disable-next-line react-hooks/globals -- the test presses from outside React
  ask = setRequest;
  // eslint-disable-next-line react-hooks/globals -- as above
  hideDock = setHidden;
  const noop = () => {};
  const props = {
    firstMapReports: null, vaultAgentPrefill: null, chatSuggestions: [], routeState: { askBusinessFlow: false },
    topologyCanvasFocus: { chatKnownSlugs: new Set(), chatKnownRelations: undefined, handleChatHoverSlug: noop },
    topologyAuthoring: { edgePanelModel: null, selectedEdge: null, setAcpRelationPreview: noop },
    topologyTurnCapture: { meaningAnalysisContext: null, analysisCapture: { onTurnStarted: () => null }, captureTaskBaseline: undefined },
    topologyAgentActivity: { acpTurnStartedAtRef: { current: null }, acpMcpServers: [{ name: 'atlas-vault' }], handleAcpTurnActivityChange: noop, handleAcpWorkReceipt: noop },
    acpRuntimeController: {
      chatMounted: !hidden, chatWidth: { width: 400, setWidth: noop, commitWidth: noop }, startAcpSession: noop, setChatMounted: noop,
      agentOpeningRequest: request, setAgentOpeningRequest: setRequest, acpRuntime: { id: 'claude-acp', label: 'Claude' }, acpRuntimes: [],
      chooseAcpRuntime: noop, setAcpPresentationVisible: noop, investigationBasis: investigates ? { vaultPath: folder, sourceRoot: '/code' } : null,
    },
    homeWorkbenchController: { acpDockFrameOpen: !hidden, acpChatOpen: !hidden },
    topologyNavigationActions: { handleSelect: noop, handleChatSuggestionAction: () => false, handleAcpMapIntent: noop },
    topologyAgentOrchestration: {
      keyChatOpen: false, closeVaultAgent: noop, vaultAgentScreenContext: null, askPrefill: null, runtimeChatOpen: !hidden, businessFlowRequest: null,
      conversationReturnedOnItsOwn: false, conversationPutAway: false, chooseAnswerer: noop, answererFocus: null, directAnswerers: [],
      codingAgentAnswerers: [], directProvider: null, localEndpoint: null,
    },
    topologyPreferences: { t: (key: string) => key, tWorkbench: (key: string) => key },
    topologyVaultReadModel: { gitVaultPath: folder, ontologyInsight: null, vault: { handle: null, status: 'loaded' }, selectedOntologyNode: null },
  } as unknown as DockProps;
  return <TopologyAgentDock {...props} />;
}
const vault = {
  status: 'loaded', handle: null, example: false, fileHandles: new Map(),
  manifest: { docs: [], tree: [], backlinks: {}, backlinkSources: {} } as never,
} as const;
const App = ({ folder, investigates = false }: { folder: string | null; investigates?: boolean }) => (
  <ToastProvider>
    <TooltipProvider>
      <FixedLocalVault vault={vault}>
        <AcpChatPanelKeeper />
        {folder ? <MapScreen folder={folder} investigates={investigates} /> : null}
      </FixedLocalVault>
    </TooltipProvider>
  </ToastProvider>
);
const toasts = () => [...document.querySelectorAll('[data-sonner-toast] [data-content]')].map((shown) => shown.textContent);
const press = (text: string, nonce: number, shown?: string) => act(async () => ask({ text, nonce, shown }));

async function openMap(investigates = false) {
  const view = render(<App folder="/vault" investigates={investigates} />);
  await waitFor(() => expect(bridge.sent.some(({ method }) => method === 'initialize')).toBe(true));
  return view;
}
async function type(text: string) {
  fireEvent.change(screen.getByTestId('acp-chat-panel').querySelector('textarea')!, { target: { value: text } });
  fireEvent.click(screen.getByTestId('acp-chat-send'));
  await screen.findByTestId('acp-starting-held');
}

afterEach(() => {
  toast.dismiss();
  resetPanelHarness();
  keptPanels.reset();
});

it('gives back a pressed request and a typed one when the person leaves the map', async () => {
  const view = await openMap();
  await press('Survey the whole codebase.', 1, 'Build the first map');
  await type('Tidy the notes');
  view.rerender(<App folder={null} />);
  await waitFor(() => expect(toasts()).toHaveLength(2));
  expect(toasts()).toEqual(expect.arrayContaining(['connectStopped.bodyBuild the first map', 'connectStopped.bodyTidy the notes']));
});

it('gives a pressed request back once when another folder opens, which never sends it', async () => {
  const view = await openMap();
  await press('Survey the whole codebase.', 2, 'Build the first map');
  view.rerender(<App folder="/other" />);
  await waitFor(() => expect(toasts()).toEqual(['connectStopped.bodyBuild the first map']));
  expect(screen.queryByTestId('acp-starting-opening')).toBeNull();
});

it('gives a pressed request back when another takes its place, and when closing the dock drops it', async () => {
  await openMap();
  await press('Survey the whole codebase.', 3, 'Build the first map');
  await press('Fix the workaround.', 4);
  await waitFor(() => expect(toasts()).toEqual(['requestNotSent.replacedBuild the first map']));
  await act(async () => ask(null));
  await waitFor(() => expect(toasts()).toContain('connectStopped.bodyFix the workaround.'));
});

it('gives back what was typed to an agent that reads another folder, whose panel no screen keeps', async () => {
  const view = await openMap(true);
  await type('Tidy the notes');
  view.rerender(<App folder={null} />);
  await waitFor(() => expect(toasts()).toEqual(['connectStopped.bodyTidy the notes']));
});

const composer = () => screen.getByTestId('acp-chat-panel').querySelector('textarea')!;

it('says once that typed words were not sent when the dock goes, and shows them in its composer again', async () => {
  await openMap();
  await type('Tidy the notes\nand the owners');
  await act(async () => hideDock(true));
  await waitFor(() => expect(screen.queryByTestId('acp-chat-panel')).toBeNull());
  await waitFor(() => expect(toasts()).toEqual(['connectStopped.bodyTidy the notes']));
  await act(async () => hideDock(false));
  await waitFor(() => expect(composer()).toHaveValue('Tidy the notes\nand the owners'));
  expect(toasts()).toHaveLength(1);
});

it('gives the words typed to an agent that reads another folder back to the map’s own conversation', async () => {
  const view = await openMap(true);
  await type('Tidy the notes\nand the owners');
  view.rerender(<App folder={null} />);
  await waitFor(() => expect(toasts()).toEqual(['connectStopped.bodyTidy the notes']));
  view.rerender(<App folder="/vault" />);
  await waitFor(() => expect(composer()).toHaveValue('Tidy the notes\nand the owners'));
});
