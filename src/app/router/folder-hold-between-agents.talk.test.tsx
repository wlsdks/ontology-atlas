/**
 * One folder, two kinds of agent, the coding one over the talk: while the built-in agent or a coding agent may write there, the
 * other starts nothing, says why, offers the first one's Stop, and goes on by itself afterwards.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { inTalk, newClaude, resetPanel, waitFor } from '@/tests/helpers/panel-over-talk';
import type { AgentTurnEvent } from '@/shared/lib/llm-connection/agent-turn-protocol';

const app = vi.hoisted(() => ({
  turns: [] as { signal: AbortSignal; onEvent: (event: AgentTurnEvent) => void; finish: () => void }[],
  applied: [] as string[],
  landApply: null as null | (() => void),
}));
vi.mock('@/shared/lib/llm-connection/tauri-agent-turn', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/llm-connection/tauri-agent-turn')>()),
  runAgentTurn: ({ signal, onEvent }: { signal: AbortSignal; onEvent: (event: AgentTurnEvent) => void }) =>
    new Promise((resolve) => { app.turns.push({ signal, onEvent, finish: () => resolve('ended') }); }),
}));
vi.mock('@/shared/lib/navigation/use-is-screen-on-show', () => ({ useIsScreenOnShow: () => () => true }));
vi.mock('@/shared/lib/llm-connection/tauri-vault-agent-tools', () => ({
  applyHeldWrite: ({ heldId }: { heldId: string }) => new Promise((resolve) => {
    app.applied.push(heldId);
    app.landApply = () => resolve({ isError: false, text: '' });
  }),
  closeVaultAgentTools: async () => undefined,
}));
const vault = vi.hoisted(() => ({ state: { handle: { root: '/vault' }, manifest: {}, refresh: async () => undefined } }));
vi.mock('@/entities/vault-session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/entities/vault-session')>()),
  useLocalVault: () => vault.state, useLocalVaultState: () => vault.state,
}));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/shared/lib/vault-folder/native-vault/tauri-vault-runtime')>()),
  getTauriVaultRootPath: (handle: { root?: string } | null) => handle?.root,
}));

import { EMPTY_SCREEN_CONTEXT } from '@/features/vault-agent/model/screen-context.fixture';
import { folderHolder, folderWriter } from '@/shared/lib/agent-chat/folder-holds';
import { AgentTalkPanel, AgentTalkPanelKeeper, folderAgents } from '@/widgets/agent-talk-panel';
import { conversations } from '@/widgets/vault-agent-panel/model/conversation-store';
import { useVaultAgent, type UseVaultAgentArgs } from '@/widgets/vault-agent-panel/model/use-vault-agent';
import { VaultAgentConversationKeeper } from '@/widgets/vault-agent-panel/ui/VaultAgentConversationKeeper';

const CODING = 'library:/vault:claude-acp';
const HELD: AgentTurnEvent = { seq: 1, kind: 'writeHeld', heldId: 'h1', callId: 'c1', name: 'patch_concept', args: { slug: 'capabilities/payment' }, shown: '{}', shownKind: 'arguments' };
const DONE: AgentTurnEvent = { seq: 2, kind: 'done' };

let builtIn: ReturnType<typeof useVaultAgent>;
function BuiltInPage() {
  // eslint-disable-next-line react-hooks/globals -- the test reads what the page would draw and presses it
  builtIn = useVaultAgent({
    provider: 'anthropic', localEndpoint: null, vaultPath: '/vault', screenContext: EMPTY_SCREEN_CONTEXT, projectInstructions: null,
    notices: { aborted: 'aborted', failed: 'failed' } as UseVaultAgentArgs['notices'],
  });
  return null;
}

function App({ coding = false, map = false, kept = true }: { coding?: boolean; map?: boolean; kept?: boolean }) {
  return (
    <>
      <AgentTalkPanelKeeper />
      <VaultAgentConversationKeeper />
      {map ? <BuiltInPage /> : null}
      {coding ? (
        <AgentTalkPanel
          keepKey={CODING} kept={kept} runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault"
          mcpServers={[{ name: 'atlas-vault' }]} resumeLatest={false}
        />
      ) : null}
    </>
  );
}

const settled = () => act(async () => { for (let turn = 0; turn < 20; turn += 1) await Promise.resolve(); });
let claude: ReturnType<typeof newClaude>;
const write = (text: string) => {
  fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
  fireEvent.click(screen.getByTestId('talk-send'));
};

/** The built-in agent is asked on the map, and the person goes to a screen with a coding agent. */
async function askBuiltInAndLeave() {
  const view = render(<App map />);
  act(() => builtIn.acceptScope());
  act(() => { void builtIn.send('Fill in payment'); });
  await waitFor(() => expect(app.turns).toHaveLength(1));
  view.rerender(<App coding />);
  return { view, turn: app.turns[0]! };
}

async function leaveBuiltInOnItsCard() {
  const { view, turn } = await askBuiltInAndLeave();
  await act(async () => { turn.onEvent(HELD); turn.onEvent(DONE); turn.finish(); });
  await waitFor(() => expect(conversations.read('/vault').approval?.status).toBe('pending'));
  return view;
}

/** A coding agent answers, and the person goes to the map. */
async function askCodingAgent({ kept = true } = {}) {
  const view = render(<App coding kept={kept} />);
  await waitFor(() => expect(screen.getByTestId('agent-talk-panel')).toHaveAttribute('data-talk-status', 'ready'));
  write('Look at the shop.');
  await waitFor(() => expect(claude.asked).toHaveLength(1));
  return view;
}

beforeEach(() => {
  claude = newClaude();
  conversations.reset();
  Object.assign(app, { turns: [], applied: [], landApply: null });
});
afterEach(async () => {
  await resetPanel();
  // A turn left open would hold the folder in the next case.
  await act(async () => { for (const { finish } of app.turns) finish(); });
});

describe('a coding agent opened while the built-in agent works in its folder', () => {
  it('starts nothing, says so, and starts by itself once the turn has ended', async () => {
    const { turn } = await askBuiltInAndLeave();
    expect(await screen.findByTestId('talk-folder-busy')).toHaveTextContent('folderBusy');
    expect(folderAgents('/vault')).toBe('working');
    await settled();
    expect(claude.starts).toBe(0);
    await act(async () => { turn.onEvent(DONE); turn.finish(); });
    await waitFor(() => expect(claude.starts).toBe(1));
    expect(screen.queryByTestId('talk-folder-busy')).toBeNull();
    expect(folderAgents('/vault')).toBe('free');
  });

  it.each<[string, () => void]>([
    ['its Stop is pressed there', () => { fireEvent.click(screen.getByTestId('talk-folder-busy-stop')); }],
    ['its permission is taken back', () => conversations.withdraw('/vault')],
    ['its folder leaves the list', () => conversations.forget('/vault')],
  ])('starts when %s, and not before the ended turn has let go', async (_how, end) => {
    const { turn } = await askBuiltInAndLeave();
    await screen.findByTestId('talk-folder-busy');
    act(end);
    expect(turn.signal.aborted).toBe(true);
    await settled();
    expect(claude.starts, 'an agent started beside a write that may still land').toBe(0);
    await act(async () => { turn.finish(); });
    await waitFor(() => expect(claude.starts).toBe(1));
  });

  it('waits for a card left after the turn, whose write one press can still land', async () => {
    const view = await leaveBuiltInOnItsCard();
    expect(await screen.findByTestId('talk-folder-busy')).toHaveTextContent('folderWaiting');
    expect(folderAgents('/vault')).toBe('stopped');
    await settled();
    expect(claude.starts).toBe(0);

    view.rerender(<App map />);
    act(() => { void builtIn.apply(); });
    await waitFor(() => expect(app.applied).toEqual(['h1']));
    view.rerender(<App coding />);
    expect(await screen.findByTestId('talk-folder-busy'), 'the pressed write has not landed').toHaveTextContent('folderBusy');
    await act(async () => { app.landApply!(); });
    await waitFor(() => expect(claude.starts).toBe(1));
  });

  it('starts when the waiting card is stopped from there, and the card then applies nothing', async () => {
    const view = await leaveBuiltInOnItsCard();
    fireEvent.click(await screen.findByTestId('talk-folder-busy-stop'));
    await waitFor(() => expect(claude.starts).toBe(1));
    view.rerender(<App map />);
    await act(async () => { await builtIn.apply(); });
    expect(builtIn.approval?.status).toBe('cancelled');
    expect(app.applied).toEqual([]);
  });

  it('finds no hold after the page that held it has gone down', async () => {
    const { view, turn } = await askBuiltInAndLeave();
    expect(folderHolder(CODING, '/vault')).not.toBeNull();
    view.unmount();
    expect(turn.signal.aborted).toBe(true);
    expect(folderHolder(CODING, '/vault')).toBeNull();
    await act(async () => { turn.finish(); });
    expect(folderHolder(CODING, '/vault')).toBeNull();
  });
});

describe('the built-in agent asked while a coding agent works in its folder', () => {
  it.each<[string, boolean]>([
    ['a conversation kept beside the pages', true],
    ['a conversation that ends with its screen', false],
  ])('sends nothing until the turn of %s ends', async (_which, kept) => {
    const view = await askCodingAgent({ kept });
    view.rerender(<App coding map kept={kept} />);
    act(() => builtIn.acceptScope());
    expect(builtIn.folderBusy).toMatchObject({ waiting: false });
    await act(async () => { await builtIn.send('Fill in payment'); });
    expect([app.turns.length, builtIn.turns.length]).toEqual([0, 0]);
    await inTalk(() => claude.finish());
    await waitFor(() => expect(builtIn.folderBusy).toBeNull());
    act(() => { void builtIn.send('Fill in payment'); });
    await waitFor(() => expect(app.turns).toHaveLength(1));
  });

  it('is told of a turn that waits for the person, and its Stop ends that turn', async () => {
    const view = await askCodingAgent();
    await inTalk(() => claude.talk.ask('a', { kind: 'write', file: '/somewhere/else.md', text: 'x', others: [] }));
    await screen.findByTestId('talk-permission-card');
    view.rerender(<App map />);
    await waitFor(() => expect(builtIn.folderBusy).toMatchObject({ waiting: true }));
    act(() => builtIn.folderBusy!.stop!());
    await waitFor(() => expect(claude.talk.did.stopped).toHaveLength(1));
    expect(claude.talk.answersTo('a')).toEqual(['refuse']);
    await waitFor(() => expect(builtIn.folderBusy).toBeNull());
  });

  it('finds no hold after the coding agent’s page has gone down', async () => {
    const view = await askCodingAgent({ kept: false });
    expect(folderWriter('', '/vault')).not.toBeNull();
    view.unmount();
    expect(folderWriter('', '/vault')).toBeNull();
  });
});
