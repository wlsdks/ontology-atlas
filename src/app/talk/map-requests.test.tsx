/** The map's own choices about a request that waits for its coding agent; the controllers around the hook are not real. */
import { act, renderHook } from '@testing-library/react';
import { useRef, useState, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { consumeQueuedAgentChatIntent, queueAgentChatIntent, requestAgentChat } from '@/shared/lib/agent-chat/agent-chat-intent';
import { writeLocalEndpoint } from '@/shared/lib/llm-connection/local-endpoint';
import { directAnswererValue } from '@/shared/ui/agent-dock/answerer-picker';
import type { AgentToolApproval, AgentTurn } from '@/features/vault-agent';
import { connectionKey, conversations } from '@/widgets/vault-agent-panel/model/conversation-store';

import { createTalkScreens, TalkContext, useTalkRequestsGivenBack, type AppTalk } from '@/widgets/agent-talk-panel';
import { useTopologyAgentOrchestration } from '@/views/home/model/agent/use-topology-agent-orchestration';

const said = vi.hoisted(() => ({ show: vi.fn() }));
vi.mock('use-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }));
vi.mock('@/shared/ui', async (original) => ({ ...await original<typeof import('@/shared/ui')>(), useToast: () => said }));

type Options = Parameters<typeof useTopologyAgentOrchestration>[0];
type Request = Parameters<typeof useTalkRequestsGivenBack>[0]['request'];
const FOLDER = '/vault';
const told = () => said.show.mock.calls.map(([message, , , named]) => [message, named?.description]);

beforeEach(() => {
  said.show.mockReset();
  localStorage.clear();
  conversations.reset();
});

const talk = { screens: createTalkScreens() } as unknown as AppTalk;
const InShell = ({ children }: { children: ReactNode }) => <TalkContext.Provider value={talk}>{children}</TalkContext.Provider>;

afterEach(() => vi.unstubAllGlobals());

type MapState = { agent: boolean; fixKey: string | null; folder?: string; isLooking?: boolean };
const openMap = (ready: boolean, askBusinessFlow = false, looks = false) => renderHook(({ agent, fixKey, folder = FOLDER, isLooking = false }: MapState) => {
  const [prepared, setPrepared] = useState<{ text: string; isKept?: boolean } | null>(null);
  const [request, setRequest] = useState<Request>(null);
  const [pending, setPending] = useState<string | null | undefined>(undefined);
  const [frameOpen, setFrameOpen] = useState(false);
  const [keyOpen, setKeyOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [enteredFolder, setEnteredFolder] = useState<string | null | undefined>(undefined);
  const frameOpenRef = useRef(frameOpen);
  const [vault] = useState({ handle: null });
  const [chatWidth] = useState({ width: 400 });
  const pendingAgentChatPromptRef = useRef<string | null>(null);
  const requestedAgentRuntimeRef = useRef<string | null>(null);
  const agentDockTouchedRef = useRef(true);
  const [noop] = useState(() => () => {});
  const [runtime] = useState({ id: 'claude-acp', label: 'Claude' });
  const [runtimes] = useState([runtime]);
  const runtimeNow = agent ? runtime : null;
  const orchestration = useTopologyAgentOrchestration({
    setOntologySearchOpen: noop, setVaultAgentPrefill: setPrepared, setRouteState: noop, agentDockTouchedRef,
    routeState: { askIntent: null, askBusinessFlow }, codeReaderRoom: { state: 'none', withdraw: noop },
    topologyIndexPresentation: { handleIndexTabExpand: noop }, topologyPreferences: { businessFlowRequestText: 'Explain the main flows.' }, topologyAuthoring: { setCreateNodeOpen: noop },
    homeWorkbenchController: {
      talkDockFrameOpenRef: frameOpenRef, setTalkPanelOpen: noop, setTalkDockFrameOpen: setFrameOpen, setVaultAgentOpen: setKeyOpen,
      talkPanelOpen: false, vaultAgentOpen: keyOpen, talkDockFrameOpen: frameOpen, enteredFolder, setEnteredFolder,
    },
    agentRuntimeController: {
      agentRuntime: runtimeNow, agentRuntimes: runtimes, agentRuntimesPending: isLooking, chooseAgentRuntime: noop, setChatMounted: setMounted, setAgentOpeningRequest: setRequest, chatWidth,
      requestedAgentRuntimeRef, setAgentRuntimeId: noop, pendingAgentChatPromptRef, setPendingAgentChatRuntimeId: setPending, pendingAgentChatRuntimeId: pending,
    },
    topologyGraphProjection: { realmTitle: null, ontologyMapGraph: { nodes: [] } },
    topologyVaultReadModel: { selectedOntologyNode: null, spotlightOn: false, gitVaultPath: folder, tAgent: (key: string) => key, vaultConceptGaps: [], vault },
  } as unknown as Options);
  useTalkRequestsGivenBack({ vaultRoot: FOLDER, runtimeId: runtimeNow?.id ?? null, ownKey: fixKey, request, setRequest });
  return { ...orchestration, prepared, request, frameOpen, mounted, keyOpen };
}, { wrapper: InShell, initialProps: { agent: ready, fixKey: null, isLooking: looks } as MapState });

const send = (text: string) => act(async () => {
  requestAgentChat('claude-acp', text, FOLDER, 'send');
});
const chooseModel = (map: ReturnType<typeof openMap>) => act(async () => map.result.current.chooseAnswerer(directAnswererValue('anthropic')));

it('gives a waiting request back when the person picks a direct model, and never hands it to the agent again', async () => {
  const map = openMap(true);
  await send('Find the owners.');
  expect(map.result.current.request?.text).toBe('Find the owners.');
  await chooseModel(map);
  expect(told()).toEqual([['connectStopped.body', 'Find the owners.']]);
  expect(map.result.current.request).toBeNull();
});

it('gives back a request still held for its agent when the person picks a direct model', async () => {
  const map = openMap(false);
  await send('Find the owners.');
  await chooseModel(map);
  expect(told()).toEqual([['connectStopped.body', 'Find the owners.']]);
  map.rerender({ agent: true, fixKey: null });
  await act(async () => {});
  expect(map.result.current.request).toBeNull();
});

it('names the first of two requests held for the same agent, and hands over the second', async () => {
  const map = openMap(false);
  await send('Find the owners.');
  await send('Survey the code.');
  expect(told()).toEqual([['requestNotSent.replaced', 'Find the owners.']]);
  map.rerender({ agent: true, fixKey: null });
  await act(async () => {});
  expect(map.result.current.request?.text).toBe('Survey the code.');
  expect(said.show).toHaveBeenCalledOnce();
});

it('gives a waiting request back when a fix takes the dock, which would hide it', async () => {
  const map = openMap(true);
  await send('Find the owners.');
  map.rerender({ agent: true, fixKey: 'fix:fixing:1' });
  expect(told()).toEqual([['connectStopped.body', 'Find the owners.']]);
  map.rerender({ agent: true, fixKey: null });
  expect(map.result.current.request).toBeNull();
});

it('takes a request prepared for one folder’s chat away as another opens', async () => {
  const map = openMap(true);
  act(() => map.result.current.askAgentAboutMissingName('Refunds'));
  expect(map.result.current.prepared).not.toBeNull();
  map.rerender({ agent: true, fixKey: null, folder: '/other' });
  expect(map.result.current.prepared).toBeNull();
});

it.each([
  ['the coding agent', true, { frameOpen: true, mounted: true, keyOpen: false }],
  ['the key panel when no coding agent is installed', false, { frameOpen: false, mounted: false, keyOpen: true }],
] as const)('an address that asks for the main flows opens %s with the words prepared, and hands over no request to send', async (_whose, ready, open) => {
  const map = openMap(ready, true);
  await act(async () => {});
  expect(map.result.current).toMatchObject(open);
  expect(map.result.current.askPrefill?.text).toContain('Explain the main flows.');
  expect(map.result.current.request).toBeNull();
});

const CARD: AgentToolApproval = { id: 'a1', status: 'pending', calls: [], reason: 'policy' };
const ANTHROPIC = { provider: 'anthropic', localEndpoint: null } as const;
const card = () => conversations.read(FOLDER).approval;
const answers = (map: ReturnType<typeof openMap>) => map.result.current.directProvider;

/** The built-in agent of the folder, asked before the person left the map: its turn runs. */
function leaveBuiltInAtWork() {
  conversations.connect(FOLDER, ANTHROPIC);
  conversations.accept(FOLDER, connectionKey(ANTHROPIC)!);
  const running = conversations.begin(FOLDER, { id: 't1', events: [] } as unknown as AgentTurn)!;
  const { id } = conversations.read(FOLDER);
  return {
    end: () => conversations.end(FOLDER, running),
    endOnCard: () => { conversations.change(FOLDER, id, () => ({ approval: CARD })); conversations.end(FOLDER, running); },
  };
}

it('keeps answering with the connection whose card waits, whatever else can answer by then, until the person picks another', async () => {
  leaveBuiltInAtWork().endOnCard();
  const map = openMap(true);
  await act(async () => {});
  expect([answers(map), map.result.current.keyOpen]).toEqual(['anthropic', true]);
  await act(async () => { writeLocalEndpoint({ baseUrl: 'http://localhost:11434', model: 'llama3.2' }); });
  act(() => map.result.current.openCodingAgent());
  expect([answers(map), map.result.current.keyOpen, map.result.current.frameOpen]).toEqual(['anthropic', true, false]);
  expect(card()).toEqual(CARD);
  await chooseModel(map);
  expect(card()).toEqual(CARD);

  await act(async () => map.result.current.chooseAnswerer('runtime:claude-acp'));
  expect(card()).toEqual({ ...CARD, status: 'cancelled', wentBecause: 'answerer' });
  expect([answers(map), map.result.current.frameOpen]).toEqual([null, true]);
});

it('leaves the answer on screen when the turn ends, and gives way to a coding agent asked for after it', async () => {
  const turn = leaveBuiltInAtWork();
  const map = openMap(true);
  await act(async () => turn.end());
  expect([answers(map), map.result.current.keyOpen]).toEqual(['anthropic', true]);
  await act(async () => map.result.current.openCodingAgent());
  expect([answers(map), map.result.current.keyOpen, map.result.current.frameOpen]).toEqual([null, false, true]);
});

it('hands a request for a coding agent over once the built-in turn it waits for has ended', async () => {
  const turn = leaveBuiltInAtWork();
  const map = openMap(true);
  await send('Find the owners.');
  expect(map.result.current).toMatchObject({ request: null, keyOpen: true, frameOpen: false });
  await act(async () => turn.end());
  expect(map.result.current).toMatchObject({ request: { text: 'Find the owners.' }, keyOpen: false, frameOpen: true });
});

it('stands open on arrival in the app with nobody gone in, until the person hides it, on every map after', async () => {
  vi.stubGlobal('__TAURI_INTERNALS__', {});
  const map = openMap(true);
  expect(map.result.current).toMatchObject({ frameOpen: true, hasEntered: false, conversationReturnedOnItsOwn: true });
  await act(async () => {});
  expect(map.result.current.hasEntered).toBe(false);
  act(() => map.result.current.hideTalk());
  map.unmount();
  expect(openMap(true).result.current.frameOpen).toBe(false);
});

it('keeps the person’s step into one folder’s talk from waking another’s', () => {
  const map = openMap(true);
  act(() => map.result.current.showTalk());
  expect(map.result.current.hasEntered).toBe(true);
  map.rerender({ agent: true, fixKey: null, folder: '/other' });
  expect(map.result.current.hasEntered).toBe(false);
});

const REQUEST = 'Correct the description of Pay an invoice.';
const STANDS_UNSENT = { prepared: { text: REQUEST, isKept: true }, request: null };

it.each(['draft', 'send'] as const)('with no agent ready, opens the panel with a request for any agent in its box, and leaves it there unsent once one is: %s', async (mode) => {
  queueAgentChatIntent(null, REQUEST, FOLDER, mode);
  const map = openMap(false);
  await act(async () => {});
  expect(map.result.current).toMatchObject({ ...STANDS_UNSENT, keyOpen: true, frameOpen: false, hasEntered: true });
  map.rerender({ agent: true, fixKey: null });
  await act(async () => {});
  expect(map.result.current).toMatchObject(STANDS_UNSENT);
});

it('waits until it has looked for an agent, and keeps the request for the next map when the person leaves before that', async () => {
  queueAgentChatIntent(null, REQUEST, FOLDER, 'draft');
  const map = openMap(false, false, true);
  await act(async () => {});
  expect(map.result.current).toMatchObject({ prepared: null, keyOpen: false });
  map.unmount();
  expect(consumeQueuedAgentChatIntent()).toEqual({ runtimeId: null, prompt: REQUEST, vaultRoot: FOLDER, mode: 'draft' });
});
