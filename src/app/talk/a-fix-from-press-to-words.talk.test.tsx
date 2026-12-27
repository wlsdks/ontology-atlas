/**
 * A fix from the press in the lens to the words the agent reads: the real lens, fix loop, dock and
 * chat panel over the talk. Rust's half, from the same press to the program, is `workarounds/fix_start/tests.rs`.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { inTalk, newClaude, resetPanel, waitFor } from '@/tests/helpers/panel-over-talk';
import { invokeOf } from '@/tests/helpers/fake-operations';
import { FixedLocalVault } from '@/tests/helpers/fixed-local-vault';

vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => {
  const isScreenOnShow = () => true;
  return { useIsScreenOnShow: () => isScreenOnShow };
});
vi.mock('@/widgets/analysis-workbench', () => ({ AnalysisWorkbench: ({ conversation }: { conversation: ReactNode }) => conversation }));
vi.mock('@/widgets/vault-agent-panel', () => ({ VaultAgentPanel: () => null, useBuiltInEnd: () => null }));

import { useWorkaroundsFixLoop } from '@/features/workarounds-fix';
import type { FixRecord } from '@/shared/lib/workarounds';
import { ToastProvider, TooltipProvider } from '@/shared/ui';
import { AgentTalkPanelKeeper } from '@/widgets/agent-talk-panel';
import { WorkaroundsLens } from '@/widgets/workarounds-lens';
import { fixRecord, manyReport } from '@/widgets/workarounds-lens/model/lens.fixture';

import { createTalkScreens, TalkContext, type AppTalk } from '@/widgets/agent-talk-panel';
import { useMapTalk } from '@/views/home/model/agent/use-map-talk';

import { TalkPiece } from './TalkPiece';

type MapSide = Parameters<typeof useMapTalk>[0];

const VAULT = '/vault';
const BRIEF = 'Remove the cause of these workarounds in Library.';
const CHECK_BRIEF = 'Run the check on the old code, then on the new.';
const TASK_AGAIN = 'The whole task again, for whoever goes on.';
const noop = () => {};
/** The page's store lives as long as the module, so each test has a place and a fix it never heard of. */
const place = () => manyReport.places[fixes]!;
const fixOf = (state: Partial<FixRecord> = {}): FixRecord => {
  const fixId = `atlas/fix-stateLater-${fixes}`;
  return fixRecord({ fixId, branch: fixId, worktree: `/fixes/${fixes}/worktree`, placeId: place().id, ...state });
};

/** What Git holds: the list Rust answers. */
let listed: FixRecord[] = [];
let asked: string[] = [];
let fixes = 0;
let claude: ReturnType<typeof newClaude>;

const doors = { talkDockFrameOpen: true, talkPanelOpen: true, vaultAgentOpen: false };
const runtimes = {
  chatMounted: true, chatWidth: { width: 400, setWidth: noop, commitWidth: noop }, startTalk: noop, setChatMounted: noop,
  agentOpeningRequest: null, setAgentOpeningRequest: noop, agentRuntime: { id: 'claude-acp', label: 'Claude' }, agentRuntimes: [],
  chooseAgentRuntime: noop, setTalkPresentationVisible: noop,
};
const talk = { folder: VAULT, doors, runtimes, screens: createTalkScreens() } as unknown as AppTalk;
const mapSide = {
  firstMapReports: null, vaultAgentPrefill: null, chatSuggestions: [], asksForPresentation: false, panelOpen: false, questionBasis: null,
  moru: { toggle: noop, onPanelMoves: noop, mayStand: false, arrival: '' },
  panelQuestion: { run: null, nonce: null, reports: null, refuse: noop }, doors, runtimes,
  topologyCanvasFocus: { chatKnownSlugs: new Set(), chatKnownRelations: undefined, handleChatHoverSlug: noop },
  topologyAuthoring: { edgePanelModel: null, setTalkRelationPreview: noop },
  topologyTurnCapture: { meaningAnalysisContext: null, analysisCapture: { state: null, setState: noop, onTurnStarted: () => null }, captureTaskBaseline: undefined },
  topologyAgentActivity: { agentLiveWork: null, talkTurnStartedAtRef: { current: null }, sessionMcpServers: [], handleTalkTurnActivityChange: noop, handleAgentWorkReceipt: noop },
  topologyNavigationActions: { handleSelect: noop, handleChatSuggestionAction: () => false, handleTalkMapIntent: noop },
  topologyAgentOrchestration: {
    hideTalk: noop, hasEntered: false, enter: noop, entries: 0, isLookingForAgent: false, vaultAgentScreenContext: null, askPrefill: null, runtimeChatOpen: true, businessFlowRequest: null, agentChatUsesRuntime: true,
    conversationReturnedOnItsOwn: false, conversationPutAway: false, chooseAnswerer: noop, answererFocus: null, directAnswerers: [],
    codingAgentAnswerers: [], directProvider: null, localEndpoint: null,
  },
  topologyVaultReadModel: { gitVaultPath: VAULT, ontologyInsight: null, vault: { handle: null, status: 'loaded' }, selectedOntologyNode: null, recentChanges: { recentNodeIds: new Set(), rows: [], windowDays: 7, reading: false } },
} as unknown as MapSide;

function MapWithLens() {
  const [shown, setShown] = useState(listed);
  const loop = useWorkaroundsFixLoop({ vaultRoot: VAULT, agent: 'Claude', fixes: shown, onFixesChanged: () => setShown([...listed]), onWorktreeGone: noop });
  useMapTalk(mapSide);
  return (
    <>
      <WorkaroundsLens
        report={manyReport}
        progress={null}
        selectedPlaceId={place().id}
        onSelect={noop}
        fixes={shown}
        runs={loop.runs}
        onFix={(placeId, shape) => loop.start(VAULT, placeId, shape)}
        fixWaitsFor={null}
        onSendBack={loop.sendBack}
        onStop={loop.stop}
        onCheckAgain={loop.checkAgain}
        deletions={loop.deletions}
        onAskToDelete={loop.onAskToDelete}
        onDelete={loop.onDelete}
        onKeep={loop.onKeep}
        onPutOnMap={noop}
        onBack={noop}
        agentReady
        agent={{ name: 'Claude', provider: 'Anthropic' }}
        conceptName={(id) => id}
      />
    </>
  );
}

const vault = {
  status: 'loaded', handle: null, example: false, fileHandles: new Map(),
  manifest: { docs: [], tree: [], backlinks: {}, backlinkSources: {} } as never,
} as const;
function Talk() {
  const view = useSyncExternalStore(talk.screens.subscribe, talk.screens.read);
  return view && <TalkPiece view={view} screens={talk.screens} isOnShow />;
}
async function openMap() {
  render(
    <ToastProvider>
      <TooltipProvider>
        <FixedLocalVault vault={vault}>
          <AgentTalkPanelKeeper />
          <TalkContext.Provider value={talk}>
            <MapWithLens />
            <Talk />
          </TalkContext.Provider>
        </FixedLocalVault>
      </TooltipProvider>
    </ToastProvider>,
  );
  // The map's own conversation, which a fix takes the seat of.
  await waitFor(() => expect(claude.starts).toBe(1));
}

const prompts = () => claude.asked;
/** The panel of `folder` starts, and gives what it was handed to a Claude Code there. */
async function agentAnswers(folder: string, message: number) {
  await act(async () => claude.isReady());
  await waitFor(() => expect(prompts()).toHaveLength(message));
  expect(claude.talk.did.opened.at(-1)).toMatchObject({ folder });
}
/** The page's store runs a check until it ends, in the next test too. */
async function checkEnds() {
  await inTalk(() => claude.finish());
  await screen.findByTestId('workarounds-result-not-run');
}
const press = (testId: string) => act(async () => { fireEvent.click(await screen.findByTestId(testId)); });
const pressNamed = (name: string) => act(async () => { fireEvent.click(await screen.findByRole('button', { name })); });

beforeEach(() => {
  listed = [];
  asked = [];
  fixes += 1;
  const { fixId, worktree } = fixOf();
  const rustHalf = async (command: string) => {
    if (command === 'workarounds_fix_start') {
      listed = [fixOf()];
      return { fixId, branch: fixId, worktree, baseCommit: 'c1', brief: BRIEF };
    }
    if (command === 'workarounds_fix_check_prepare') return { fixId, baseWorktree: `/fixes/${fixes}/check`, worktree, checkFiles: ['a.test.ts'], brief: CHECK_BRIEF, leftOut: [] };
    if (command === 'workarounds_fix_judge') return { kind: 'notRun', reason: 'noReport' };
    return null;
  };
  const answers = invokeOf({ fix_task_again: () => TASK_AGAIN, fix_worktree_delete: { offer: () => ({ refused: { code: 'fix-operation-open', class: 'changed', retry: { kind: 'never' } } as const }), press: () => [] } }, rustHalf);
  claude = newClaude();
  claude.holdStarts();
  vi.stubGlobal('isTauri', true);
  vi.stubGlobal('__TAURI_INTERNALS__', { invoke: async (command: string, args: unknown) => {
    asked.push(command);
    return answers(command, args);
  } });
});
afterEach(async () => {
  await resetPanel();
  vi.unstubAllGlobals();
});

it('hands the agent the brief of the press, in the worktree of the fix', async () => {
  await openMap();
  await press('workarounds-fix-press');
  await agentAnswers(`/fixes/${fixes}/worktree`, 1);
  await waitFor(() => expect(prompts()).toHaveLength(1));
  expect(prompts()[0]).toContain(BRIEF);
  await waitFor(() => expect(screen.getByTestId('workarounds-run-working')).toBeInTheDocument());

  await inTalk(() => claude.finish());
  await agentAnswers(`/fixes/${fixes}/check`, 2);
  await waitFor(() => expect(prompts()).toHaveLength(2));
  expect(prompts()[1]).toContain(CHECK_BRIEF);
  await checkEnds();
});

it('ends by Stop before the agent took the brief, which it then never reads, and offers the discard', async () => {
  await openMap();
  await press('workarounds-fix-press');
  await screen.findByTestId('workarounds-run-working');
  await pressNamed('run.stop');
  expect(screen.getByTestId('workarounds-run-stopped')).toBeInTheDocument();
  await act(async () => claude.isReady());
  await screen.findByText('status.ready');
  expect(prompts()).toEqual([]);
  await press('workarounds-discard');
  expect(asked).toContain('fix_worktree_delete');
});

it('goes on with a fix that only Git still knows, as after a restart: it is checked, or discarded', async () => {
  listed = [fixOf({ state: 'open', verdict: null })];
  await openMap();
  expect(screen.getByTestId('workarounds-result-not-run')).toBeInTheDocument();
  expect(screen.queryByTestId('workarounds-fix-already-running')).toBeNull();
  await press('workarounds-discard');
  expect(asked).toContain('fix_worktree_delete');
  await pressNamed('result.checkAgain');
  await agentAnswers(`/fixes/${fixes}/check`, 1);
  await waitFor(() => expect(prompts()).toHaveLength(1));
  expect(prompts()[0]).toContain(CHECK_BRIEF);
  await checkEnds();
});

it('tells the agent the whole task when a fix is sent back after a restart', async () => {
  listed = [fixOf({ state: 'open', verdict: { kind: 'nothingRemoved' } })];
  await openMap();
  await pressNamed('result.sendBack:{"agent":"Claude"}');
  await agentAnswers(`/fixes/${fixes}/worktree`, 1);
  await waitFor(() => expect(prompts()).toHaveLength(1));
  expect(prompts()[0]).toContain(`${TASK_AGAIN}\nresult.nothingRemoved`);
});
