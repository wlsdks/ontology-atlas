/** The map's own choices about a request that waits for its coding agent; the controllers around the hook are not real. */
import { act, renderHook } from '@testing-library/react';
import { useRef, useState } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';

import { requestAgentChat } from '@/shared/lib/agent-chat/agent-chat-intent';
import { directAnswererValue } from '@/shared/ui/agent-dock/answerer-picker';

import { useMapRequestsGivenBack } from './use-map-requests-given-back';
import { useTopologyAgentOrchestration } from './use-topology-agent-orchestration';

const said = vi.hoisted(() => ({ show: vi.fn() }));
vi.mock('use-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }));
vi.mock('@/shared/ui', async (original) => ({ ...await original<typeof import('@/shared/ui')>(), useToast: () => said }));

type Options = Parameters<typeof useTopologyAgentOrchestration>[0];
type Request = Parameters<typeof useMapRequestsGivenBack>[0]['request'];
const FOLDER = '/vault';
const told = () => said.show.mock.calls.map(([message, , , named]) => [message, named?.description]);

beforeEach(() => {
  said.show.mockReset();
  localStorage.clear();
});

const openMap = (ready: boolean, askBusinessFlow = false) => renderHook(({ agent, fixKey }: { agent: boolean; fixKey: string | null }) => {
  const [request, setRequest] = useState<Request>(null);
  const [pending, setPending] = useState<string | null | undefined>(undefined);
  const [frameOpen, setFrameOpen] = useState(false);
  const [keyOpen, setKeyOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const frameOpenRef = useRef(frameOpen);
  const [vault] = useState({ handle: null });
  const [chatWidth] = useState({ width: 400 });
  const pendingAgentChatPromptRef = useRef<string | null>(null);
  const requestedAcpRuntimeRef = useRef<string | null>(null);
  const agentDockTouchedRef = useRef(true);
  const [noop] = useState(() => () => {});
  const [runtime] = useState({ id: 'claude-acp', label: 'Claude' });
  const [runtimes] = useState([runtime]);
  const runtimeNow = agent ? runtime : null;
  const orchestration = useTopologyAgentOrchestration({
    setOntologySearchOpen: noop, setVaultAgentPrefill: noop, setRouteState: noop, agentDockTouchedRef, agentDockDefaultOpen: false,
    routeState: { askIntent: null, askBusinessFlow }, codeReaderRoom: { state: 'none', withdraw: noop },
    topologyIndexPresentation: { handleIndexTabExpand: noop }, topologyPreferences: { businessFlowRequestText: 'Explain the main flows.' }, topologyAuthoring: { setCreateNodeOpen: noop },
    homeWorkbenchController: {
      acpDockFrameOpenRef: frameOpenRef, setAcpChatOpen: noop, setAcpDockFrameOpen: setFrameOpen, setVaultAgentOpen: setKeyOpen,
      acpChatOpen: false, vaultAgentOpen: keyOpen, acpDockFrameOpen: frameOpen,
    },
    acpRuntimeController: {
      acpRuntime: runtimeNow, acpRuntimes: runtimes, chooseAcpRuntime: noop, setChatMounted: setMounted, setAgentOpeningRequest: setRequest, chatWidth,
      requestedAcpRuntimeRef, setAcpRuntimeId: noop, pendingAgentChatPromptRef, setPendingAgentChatRuntimeId: setPending, pendingAgentChatRuntimeId: pending,
    },
    topologyGraphProjection: { realmTitle: null, ontologyMapGraph: { nodes: [] } },
    topologyVaultReadModel: { selectedOntologyNode: null, spotlightOn: false, gitVaultPath: FOLDER, tAgent: (key: string) => key, vaultConceptGaps: [], vault },
  } as unknown as Options);
  useMapRequestsGivenBack({ vaultRoot: FOLDER, runtimeId: runtimeNow?.id ?? null, fixKey, request, setRequest });
  return { ...orchestration, request, frameOpen, mounted, keyOpen };
}, { initialProps: { agent: ready, fixKey: null as string | null } });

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
