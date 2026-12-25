/**
 * The map's dock with the real panel, its keeper and the session over the fake agent: what the person
 * pressed or typed while the agent starts is given back when the map goes. The map around it is not real.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { toast } from 'sonner';
import { afterEach, expect, it, vi } from 'vitest';

import { bridge, replyTo, resetPanelHarness, waitFor } from '@/tests/helpers/acp-chat-panel-harness';
import { forgetChatDraft } from '@/shared/lib/agent-chat/chat-drafts';
import { useMessageBox } from '@/shared/lib/agent-chat/use-message-box';
import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';

vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => {
  const isScreenOnShow = () => true;
  return { useIsScreenOnShow: () => isScreenOnShow };
});
/** The app holds no agent program here, so the chat of the map is the page's own. */
vi.mock('@tauri-apps/api/core', async (importOriginal) => {
  const real = await importOriginal<typeof import('@tauri-apps/api/core')>();
  const { invokeOf } = await import('@/tests/helpers/fake-operations');
  return { ...real, invoke: invokeOf({ agent_programs_in_app: () => ({ programs: [] }) }, (command, input) => real.invoke(command, input as never)) };
});
vi.mock('@/widgets/analysis-workbench', () => ({ AnalysisWorkbench: ({ conversation }: { conversation: ReactNode }) => conversation }));
/** The built-in chat by its box alone, which is the dock's own. */
vi.mock('@/widgets/vault-agent-panel', () => ({
  VaultAgentPanel: function BuiltInBox({ open, vaultPath, draftStore, prefillRequest }: { open: boolean; vaultPath: string } & Parameters<typeof useMessageBox>[0]) {
    const { box, setDraft } = useMessageBox({ draftStore, prefillRequest, shownAt: open ? vaultPath : null });
    return open ? <textarea data-testid="built-in-box" value={box.draft} onChange={(event) => setDraft(event.target.value)} /> : null;
  },
}));

import { ToastProvider, TooltipProvider } from '@/shared/ui';
import { AcpChatPanelKeeper } from '@/widgets/acp-chat-panel';
import { keptPanels } from '@/widgets/acp-chat-panel/model/kept-panels';

import { TopologyAgentDock } from './TopologyAgentDock';

type DockProps = ComponentProps<typeof TopologyAgentDock>;
type Request = DockProps['acpRuntimeController']['agentOpeningRequest'];

const TOOLS = [{ id: 'claude-acp', label: 'Claude' }, { id: 'codex-acp', label: 'Codex' }];

let ask: (request: Request) => void;
let hideDock: (hidden: boolean | 'working') => void;
let openBuiltIn: (open: boolean) => void;
/** Words the app puts in the composer: from an address (`askPrefill`) or from a button on the map (`vaultAgentPrefill`). */
type Prepared = { askPrefill?: { text: string; nonce: number }; vaultAgentPrefill?: { text: string; nonce: number } };
let prepare: (words: Prepared) => void;
function MapScreen({ folder, investigates, opensBuiltIn }: { folder: string; investigates: boolean; opensBuiltIn: boolean }) {
  // `working`: closed while its agent still works, so its panel stays mounted behind the closed frame.
  const [hidden, setHidden] = useState<boolean | 'working'>(opensBuiltIn);
  const [request, setRequest] = useState<Request>(null);
  const [prepared, setPrepared] = useState<Prepared>({});
  const [tool, setTool] = useState(TOOLS[0]!);
  const [isBuiltInOpen, setBuiltInOpen] = useState(opensBuiltIn);
  // eslint-disable-next-line react-hooks/globals -- the test presses from outside React
  ask = setRequest;
  // eslint-disable-next-line react-hooks/globals -- as above
  hideDock = setHidden;
  // eslint-disable-next-line react-hooks/globals -- as above
  openBuiltIn = (open) => { setBuiltInOpen(open); setHidden(open ? 'working' : false); };
  // eslint-disable-next-line react-hooks/globals -- as above
  prepare = setPrepared;
  const noop = () => {};
  const props = {
    firstMapReports: null, vaultAgentPrefill: prepared.vaultAgentPrefill ?? null, chatSuggestions: [], routeState: { askBusinessFlow: false },
    topologyCanvasFocus: { chatKnownSlugs: new Set(), chatKnownRelations: undefined, handleChatHoverSlug: noop },
    topologyAuthoring: { edgePanelModel: null, selectedEdge: null, setAcpRelationPreview: noop },
    topologyTurnCapture: { meaningAnalysisContext: null, analysisCapture: { onTurnStarted: () => null }, captureTaskBaseline: undefined },
    topologyAgentActivity: { acpTurnStartedAtRef: { current: null }, acpMcpServers: [{ name: 'atlas-vault' }], handleAcpTurnActivityChange: noop, handleAcpWorkReceipt: noop },
    acpRuntimeController: {
      chatMounted: hidden !== true, chatWidth: { width: 400, setWidth: noop, commitWidth: noop }, startAcpSession: noop, setChatMounted: noop,
      agentOpeningRequest: request, setAgentOpeningRequest: setRequest, acpRuntime: tool, acpRuntimes: TOOLS,
      chooseAcpRuntime: (id: string) => setTool(TOOLS.find((one) => one.id === id)!), setAcpPresentationVisible: noop, investigationBasis: investigates ? { vaultPath: folder, sourceRoot: '/code' } : null,
    },
    homeWorkbenchController: { acpDockFrameOpen: !hidden, acpChatOpen: !hidden },
    topologyNavigationActions: { handleSelect: noop, handleChatSuggestionAction: () => false, handleAcpMapIntent: noop },
    topologyAgentOrchestration: {
      keyChatOpen: isBuiltInOpen, closeVaultAgent: noop, vaultAgentScreenContext: null, askPrefill: prepared.askPrefill ?? null, runtimeChatOpen: !hidden, businessFlowRequest: null,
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
const App = ({ folder, investigates = false, opensBuiltIn = false }: { folder: string | null; investigates?: boolean; opensBuiltIn?: boolean }) => (
  <ToastProvider>
    <TooltipProvider>
      <FixedLocalVault vault={vault}>
        <AcpChatPanelKeeper />
        {folder ? <MapScreen folder={folder} investigates={investigates} opensBuiltIn={opensBuiltIn} /> : null}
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
async function answerStart() {
  replyTo('initialize', { protocolVersion: 1 });
  await waitFor(() => expect(bridge.sent.some(({ method }) => method === 'session/list')).toBe(true));
  replyTo('session/list', { sessions: [] });
  await waitFor(() => expect(bridge.sent.some(({ method }) => method === 'session/new')).toBe(true));
  replyTo('session/new', { sessionId: 's-1' });
  await waitFor(() => expect(bridge.sent.some(({ method }) => method === 'session/prompt')).toBe(true));
}
async function type(text: string) {
  fireEvent.change(screen.getByTestId('acp-chat-panel').querySelector('textarea')!, { target: { value: text } });
  fireEvent.click(screen.getByTestId('acp-chat-send'));
  await screen.findByTestId('acp-starting-held');
}

afterEach(async () => {
  toast.dismiss();
  await resetPanelHarness();
  keptPanels.reset();
  forgetChatDraft('map:/vault');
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

const sent = (method: string) => bridge.sent.filter((message) => message.method === method);
const prompts = () => sent('session/prompt').map(({ params }) => JSON.stringify((params as { prompt: unknown }).prompt));
async function connect(times: number) {
  await waitFor(() => expect(sent('initialize')).toHaveLength(times));
  replyTo('initialize', { protocolVersion: 1 });
  await waitFor(() => expect(sent('session/list')).toHaveLength(times));
  replyTo('session/list', { sessions: [] });
  await waitFor(() => expect(sent('session/new')).toHaveLength(times));
  replyTo('session/new', { sessionId: `s-${times}` });
}
const runs = () => waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'thinking'));
const pickCodex = () => act(async () => keptPanels.toolPicker('map:/vault:claude-acp')('codex-acp'));

it('sends a pressed request again, once, from the tool the person picks while it runs', async () => {
  await openMap();
  await press('Survey the whole codebase.', 20, 'Build the first map');
  await connect(1);
  await runs();
  await pickCodex();
  await connect(2);
  await waitFor(() => expect(sent('session/set_mode')).toHaveLength(1));
  replyTo('session/set_mode', {});
  await waitFor(() => expect(prompts()).toHaveLength(2));
  expect(prompts()[1]).toContain('Survey the whole codebase.');
  expect(toasts()).toEqual([]);
});

/** "Fix the workaround." is pressed while the first request runs, and goes out as that one ends. */
async function runsAfterAnother(first: number) {
  await press('Survey the whole codebase.', first, 'Build the first map');
  await connect(1);
  await runs();
  await press('Fix the workaround.', first + 1);
  await act(async () => replyTo('session/prompt', { stopReason: 'end_turn' }));
  await waitFor(() => expect(prompts()).toHaveLength(2));
  await runs();
}

it('sends a request that had waited behind another one again from the tool the person picks', async () => {
  await openMap();
  await runsAfterAnother(24);
  await pickCodex();
  await connect(2);
  await waitFor(() => expect(sent('session/set_mode')).toHaveLength(1));
  replyTo('session/set_mode', {});
  await waitFor(() => expect(prompts()).toHaveLength(3));
  expect(prompts()[2]).toContain('Fix the workaround.');
  expect(toasts()).toEqual([]);
});

it('says that a request that had waited behind another one did not finish as the map of another folder’s agent goes', async () => {
  const view = await openMap(true);
  await runsAfterAnother(26);
  view.rerender(<App folder={null} />);
  await waitFor(() => expect(toasts()).toEqual(['requestNotSent.closedFix the workaround.']));
});

it('says that the switch ended typed words of an agent that reads another folder', async () => {
  await openMap(true);
  await type('Tidy the notes');
  await connect(1);
  await runs();
  fireEvent.click(screen.getByTestId('acp-chat-runtime'));
  fireEvent.click(await screen.findByRole('option', { name: /Codex/ }));
  await waitFor(() => expect(toasts()).toEqual(['requestNotSent.cutOffTidy the notes']));
});

it('says nothing of a request that was sent as the next one takes its place or the person goes', async () => {
  const view = await openMap();
  await press('Survey the whole codebase.', 21, 'Build the first map');
  await connect(1);
  await runs();
  act(() => replyTo('session/prompt', { stopReason: 'end_turn' }));
  await press('Fix the workaround.', 22);
  await waitFor(() => expect(prompts()).toHaveLength(2));
  await runs();
  await act(async () => replyTo('session/prompt', { stopReason: 'end_turn' }));
  view.rerender(<App folder={null} />);
  await waitFor(() => expect(bridge.stopped).toHaveLength(1));
  view.rerender(<App folder="/vault" />);
  await connect(2);
  await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
  expect(prompts()).toHaveLength(2);
  expect(toasts()).toEqual([]);
});

it.each([
  ['a pressed request', () => press('Survey the whole codebase.', 23, 'Build the first map'), 'Build the first map'],
  ['typed words', () => type('Tidy the notes\nand the owners'), 'Tidy the notes'],
] as const)('says that %s did not finish when the agent reads another folder and the map goes', async (_what, asks, named) => {
  const view = await openMap(true);
  await asks();
  await connect(1);
  await runs();
  view.rerender(<App folder={null} />);
  await waitFor(() => expect(toasts()).toEqual([`requestNotSent.closed${named}`]));
});

it.each([
  ['had its answer', () => replyTo('session/prompt', { stopReason: 'end_turn' })],
  ['was stopped', () => { fireEvent.click(screen.getByTestId('acp-chat-stop')); }],
] as const)('says nothing as the map goes when a question of an agent that reads another folder %s', async (_how, ends) => {
  const view = await openMap(true);
  await type('Tidy the notes');
  await connect(1);
  await runs();
  await act(async () => ends());
  view.rerender(<App folder={null} />);
  await waitFor(() => expect(bridge.stopped).toHaveLength(1));
  expect(toasts()).toEqual([]);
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

/** Each row has its own nonce: a nonce already sent is never sent again, which would hide an automatic send. */
it.each([
  ['an address', 30, 'askPrefill'],
  ['a button on the map', 31, 'vaultAgentPrefill'],
] as const)('puts words prepared by %s in the composer and sends them only when the person presses send', async (_from, nonce, prop) => {
  await openMap();
  await act(async () => prepare({ [prop]: { text: 'Explain the main flows.', nonce } }));
  await connect(1);
  // `thinking` is what an automatic send would reach; stopping at it lets the empty list below say so.
  await waitFor(() => expect(screen.getByTestId('acp-chat-panel').dataset.acpStatus).toMatch(/^(ready|thinking)$/));
  await act(async () => {});
  expect(prompts()).toEqual([]);
  expect(composer()).toHaveValue('Explain the main flows.');
  fireEvent.click(screen.getByTestId('acp-chat-send'));
  await waitFor(() => expect(prompts()).toHaveLength(1));
  expect(prompts()[0]).toContain('Explain the main flows.');
});

it('gives the map its width back when the dock closes over an agent that still works', async () => {
  await openMap();
  const frame = () => document.querySelector<HTMLElement>('[data-agent-dock-frame]')!.style.width;
  expect(frame()).toBe('400px');
  await act(async () => hideDock('working'));
  expect(screen.getByTestId('acp-chat-panel')).toBeInTheDocument();
  expect(frame()).toBe('0px');
});

it('leaves the box alone while the built-in chat is open over a turn that still runs, and reads it again after', async () => {
  await openMap();
  const box = () => screen.getByTestId('acp-chat-panel').querySelector('textarea')!;
  await act(async () => prepare({ vaultAgentPrefill: { text: 'Check the cart.', nonce: 1 } }));
  expect(box()).toHaveValue('Check the cart.');
  await act(async () => openBuiltIn(true));
  const builtIn = screen.getByTestId('built-in-box');
  expect(builtIn).toHaveValue('Check the cart.');
  fireEvent.change(builtIn, { target: { value: '' } });
  fireEvent.change(builtIn, { target: { value: 'Which parts of checkout' } });
  await act(async () => openBuiltIn(false));
  expect(box()).toHaveValue('Which parts of checkout');
  await act(async () => openBuiltIn(true));
  expect(screen.getByTestId('built-in-box')).toHaveValue('Which parts of checkout');
});

it('reads the box again when a conversation comes back to a map whose built-in chat was typed in', async () => {
  const view = await openMap();
  const box = () => screen.getByTestId('acp-chat-panel').querySelector('textarea')!;
  await press('Survey the whole codebase.', 5);
  await answerStart();
  await act(async () => prepare({ vaultAgentPrefill: { text: 'Check the cart.', nonce: 2 } }));
  view.rerender(<App folder={null} />);
  view.rerender(<App folder="/vault" opensBuiltIn />);
  fireEvent.change(await screen.findByTestId('built-in-box'), { target: { value: 'Which parts of checkout' } });
  await act(async () => openBuiltIn(false));
  expect(box()).toHaveValue('Which parts of checkout');
});
