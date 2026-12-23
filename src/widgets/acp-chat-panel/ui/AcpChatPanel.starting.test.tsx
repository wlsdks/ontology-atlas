/**
 * Starting a tool and sending the first request: download progress, the turn stage, held and
 * opening requests; what a request sends; one adapter per folder and conversation.
 * The fake agent and boot helpers live in `tests/helpers/acp-chat-panel-harness.tsx`.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  answerFor,
  bootSession,
  bridge,
  emit,
  permissionRequest,
  replyTo,
  resetPanelHarness,
  startUserTurn,
  waitFor,
} from '@/tests/helpers/acp-chat-panel-harness';
import { CELEBRATION_MOTIONS } from '@/shared/ui/marks/moru/moru-rows';
import { endingLosesWords } from '@/shared/lib/navigation/unsaved-text';
import { keptPanels } from '../model/kept-panels';
import { TURN_DONE_HOLD_MS } from './chat-panel/turn/TurnWorkStage';
import { AcpChatPanel } from './AcpChatPanel';

afterEach(resetPanelHarness);

describe('first download: a starting indicator alone is not enough (2026-08-19)', () => {
  it('says that it is downloading with measured progress (MB) and withdraws it when ready', async () => {
    render(
      <AcpChatPanel
        resumeLatest={false}
        runtimeId="claude-acp"
        runtimeLabel="Claude Code"
        vaultRoot="/vault"
        mcpServers={[{ name: 'atlas-vault' }]}
      />,
    );
    // Starting (before the handshake) — Rust announces the first download.
    await waitFor(() => expect(bridge.notice).toBeTruthy());
    bridge.notice?.('npx-first-run-download');

    const card = await screen.findByTestId('acp-starting');
    expect(card.textContent).toContain('firstRun.title');
    expect(card.textContent).toContain('firstRun.body');
    // No progress yet — **nothing is invented.**
    expect(screen.queryByTestId('acp-first-run-progress')).toBeNull();

    // A number is stated only once the measured growth of the cache directory arrives.
    bridge.notice?.('npx-download-progress:12');
    await waitFor(() =>
      expect(screen.getByTestId('acp-first-run-progress').textContent).toContain(
        'firstRun.progress:{"mb":12}',
      ),
    );

    // Once the handshake finishes and it is ready, the download indicator disappears.
    replyTo('initialize', { protocolVersion: 1 });
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/new')).toBe(true));
    replyTo('session/new', { sessionId: 's-1' });
    await waitFor(() =>
      expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'),
    );
    expect(screen.queryByTestId('acp-starting')).toBeNull();
  });

  it('builds the indicator from progress notices alone even if the first notice was missed, since a notice sent before subscribing can be lost', async () => {
    render(
      <AcpChatPanel
        resumeLatest={false}
        runtimeId="claude-acp"
        runtimeLabel="Claude Code"
        vaultRoot="/vault"
        mcpServers={[{ name: 'atlas-vault' }]}
      />,
    );
    await waitFor(() => expect(bridge.notice).toBeTruthy());
    // Progress notices arrive without a preceding `npx-first-run-download`.
    bridge.notice?.('npx-download-progress:7');
    await screen.findByTestId('acp-starting');
    expect(screen.getByTestId('acp-first-run-progress').textContent).toContain(
      'firstRun.progress:{"mb":7}',
    );
  });

  it('previews the first asks, not yet pressable, while the tool opens, and the composer names the picked concept', async () => {
    render(
      <AcpChatPanel
        resumeLatest={false}
        runtimeId="claude-acp"
        runtimeLabel="Claude Code"
        vaultRoot="/vault"
        mcpServers={[{ name: 'atlas-vault' }]}
        suggestions={[{ kind: 'check', params: { count: 80 } }]}
        composerSubject="Checkout"
      />,
    );
    await screen.findByTestId('acp-starting');
    const preview = screen.getByTestId('acp-starting-suggestion-check');
    // A preview, not a disabled button: nothing in it can be pressed or focused.
    expect(preview.tagName).toBe('LI');
    expect(within(screen.getByTestId('acp-starting-suggestions')).queryAllByRole('button')).toHaveLength(0);
    // The live row is a different element; the preview must not answer for it.
    expect(screen.queryByTestId('acp-chat-suggestion-check')).toBeNull();
    const composer = screen.getByTestId('acp-chat-composer').querySelector('textarea')!;
    expect(composer.getAttribute('placeholder')).toContain('composerPlaceholderSubject');
    expect(composer.getAttribute('placeholder')).toContain('Checkout');
  });

  it('an ordinary start with no download also waits in the middle of the screen, since one chip at the top right is not enough', async () => {
    render(
      <AcpChatPanel
        resumeLatest={false}
        runtimeId="claude-acp"
        runtimeLabel="Claude Code"
        vaultRoot="/vault"
        mcpServers={[{ name: 'atlas-vault' }]}
      />,
    );
    const waiting = await screen.findByTestId('acp-starting');
    expect(waiting.textContent).toContain('starting.title');
    expect(screen.getAllByTestId('brand-waiting-mark')).toHaveLength(1);
    // No download, so nothing claims one — and no invented megabytes.
    expect(waiting.textContent).not.toContain('firstRun.title');
    expect(screen.queryByTestId('acp-first-run-progress')).toBeNull();
    // The 「ask me anything」 hint must not invite input into a tool that cannot answer yet.
    expect(screen.queryByTestId('acp-chat-empty')).toBeNull();
  });

  it('shows the turn at work from the send on, names the open call and the reported plan, and keeps one finished row', async () => {
    const update = (body: Record<string, unknown>) =>
      act(() => emit({ jsonrpc: '2.0', method: 'session/update', params: { update: body } }));
    await bootSession();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'First question' } });
    expect(endingLosesWords(), 'an unsent message is lost with the app').toBe(true);
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    expect(endingLosesWords()).toBe(false);
    const stage = await screen.findByTestId('acp-turn-work');
    expect(stage).toHaveAttribute('data-work-kind', 'thinking');
    expect(within(stage).getAllByTestId('moru-floor-cell')).toHaveLength(1);
    expect(within(stage).getByRole('progressbar')).not.toHaveAttribute('aria-valuenow');

    update({ sessionUpdate: 'tool_call', toolCallId: 't1', title: 'mcp__atlas-vault__read_source', kind: 'read', status: 'in_progress', rawInput: { path: 'src/app/page.tsx' } });
    await waitFor(() => expect(screen.getByTestId('acp-turn-work')).toHaveAttribute('data-work-kind', 'reading'));
    expect(screen.getByTestId('acp-turn-work-now')).toHaveTextContent('tool.readSource');
    expect(screen.getByTestId('acp-turn-work-detail')).toHaveTextContent('page.tsx');
    update({
      sessionUpdate: 'plan',
      entries: [
        { content: 'Read the code', priority: 'high', status: 'completed' },
        { content: 'Record the paths', priority: 'high', status: 'pending' },
      ],
    });
    await waitFor(() =>
      expect(within(screen.getByTestId('acp-turn-work')).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50'),
    );

    // Answer text does not end the work: the turn is still running.
    update({ sessionUpdate: 'tool_call_update', toolCallId: 't1', status: 'completed' });
    update({ sessionUpdate: 'agent_message_chunk', content: { text: 'Here is the answer.' } });
    await waitFor(() => expect(screen.getByTestId('acp-turn-work')).toHaveAttribute('data-work-kind', 'answering'));
    act(() => replyTo('session/prompt', { stopReason: 'end_turn' }));
    await waitFor(() => expect(screen.getByTestId('acp-turn-work')).toHaveAttribute('data-work-phase', 'done'));
    expect(CELEBRATION_MOTIONS).toContain(screen.getByTestId('moru-floor-cell').getAttribute('data-moru-motion'));

    // The next turn takes the row back to work; a permission request and Stop both clear it.
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Second question' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await waitFor(() => expect(screen.getByTestId('acp-turn-work')).toHaveAttribute('data-work-phase', 'working'));
    act(() => emit(permissionRequest('/somewhere/else.md')));
    await screen.findByTestId('acp-permission-card');
    await waitFor(() => expect(screen.queryByTestId('acp-turn-work')).toBeNull());
    fireEvent.click(screen.getByTestId('acp-permission-reject'));
    await screen.findByTestId('acp-turn-work');
    fireEvent.click(screen.getByTestId('acp-chat-stop'));
    await waitFor(() => expect(screen.queryByTestId('acp-turn-work')).toBeNull());
    // The adapter has not acknowledged Stop; the UI does not fabricate a terminal state.
    expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'thinking');
    act(() => replyTo('session/prompt', { stopReason: 'cancelled' }));
    await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
    expect(screen.queryByTestId('acp-turn-work')).toBeNull();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Third question' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await screen.findByTestId('acp-turn-work');
  });

  it('reads as thinking again once the agent said a sentence and went quiet', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await bootSession();
      fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Question' } });
      fireEvent.click(screen.getByTestId('acp-chat-send'));
      await screen.findByTestId('acp-turn-work');
      act(() => emit({ jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'agent_message_chunk', content: { text: 'I will read the map first.' } } } }));
      await waitFor(() => expect(screen.getByTestId('acp-turn-work')).toHaveAttribute('data-work-kind', 'answering'));
      await vi.advanceTimersByTimeAsync(5_000);
      await waitFor(() => expect(screen.getByTestId('acp-turn-work')).toHaveAttribute('data-work-kind', 'thinking'));
    } finally {
      vi.useRealTimers();
    }
  });

  it('folds the finished stage away after its dance', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await bootSession();
      expect(screen.queryByTestId('acp-turn-work')).toBeNull();
      fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Question' } });
      fireEvent.click(screen.getByTestId('acp-chat-send'));
      await screen.findByTestId('acp-turn-work');
      act(() => emit({ jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'agent_message_chunk', content: { text: 'Answer.' } } } }));
      act(() => replyTo('session/prompt', { stopReason: 'end_turn' }));
      await waitFor(() => expect(screen.getByTestId('acp-turn-work')).toHaveAttribute('data-work-phase', 'done'));
      await vi.advanceTimersByTimeAsync(TURN_DONE_HOLD_MS + 1_000);
      await waitFor(() => expect(screen.queryByTestId('acp-turn-work')).toBeNull());
    } finally {
      vi.useRealTimers();
    }
  });

  it('holds a request pressed while the agent starts, shows it, and sends it once when ready', async () => {
    render(<AcpChatPanel resumeLatest={false} runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault" mcpServers={[{ name: 'atlas-vault' }]} />);
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
    const prompts = () => bridge.sent.filter((m) => m.method === 'session/prompt');

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Summarise the budget page' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    expect(within(screen.getByTestId('acp-starting-held')).getByText('Summarise the budget page')).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toHaveValue('');
    // A second press replaces the held request rather than queueing both.
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'List the payment concepts' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    expect(screen.getByTestId('acp-starting-held')).toHaveTextContent('List the payment concepts');
    expect(prompts()).toHaveLength(0);

    replyTo('initialize', { protocolVersion: 1 });
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/new')).toBe(true));
    replyTo('session/new', { sessionId: 's-1' });
    await waitFor(() => expect(prompts()).toHaveLength(1));
    expect((prompts()[0] as { params?: { prompt?: Array<{ text?: string }> } }).params?.prompt?.[0]?.text).toBe('List the payment concepts');
    replyTo('session/prompt', { stopReason: 'end_turn' });
    await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
    expect(prompts()).toHaveLength(1);
  });

  it('holds a request pressed while the dock still opens, before the agent is asked to start', async () => {
    const panel = (sessionEnabled: boolean) => (
      <AcpChatPanel resumeLatest={false} runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault" mcpServers={[{ name: 'atlas-vault' }]} sessionEnabled={sessionEnabled} />
    );
    const view = render(panel(false));
    expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'starting');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Summarise the budget page' } });
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    expect(screen.getByTestId('acp-starting-held')).toHaveTextContent('Summarise the budget page');
    expect(screen.getByRole('textbox')).toHaveValue('');

    view.rerender(panel(true));
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
    replyTo('initialize', { protocolVersion: 1 });
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/new')).toBe(true));
    replyTo('session/new', { sessionId: 's-1' });
    await waitFor(() => expect(bridge.sent.filter((m) => m.method === 'session/prompt')).toHaveLength(1));
  });

  it('drops a held request when the runtime changes, putting it back in the box unsent', async () => {
    const props = { runtimeLabel: 'Claude Code', vaultRoot: '/vault', mcpServers: [{ name: 'atlas-vault' }] };
    const view = render(<AcpChatPanel resumeLatest={false} runtimeId="claude-acp" {...props} />);
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Summarise the budget page' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await screen.findByTestId('acp-starting-held');

    view.rerender(<AcpChatPanel resumeLatest={false} runtimeId="codex-acp" {...props} />);
    expect(screen.queryByTestId('acp-starting-held')).toBeNull();
    expect(screen.getByRole('textbox')).toHaveValue('Summarise the budget page');
    replyTo('initialize', { protocolVersion: 1 });
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/new')).toBe(true));
    replyTo('session/new', { sessionId: 's-1' });
    await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
    expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(false);
  });

  it('puts a held request back in the box when the person stops the start', async () => {
    render(<AcpChatPanel resumeLatest={false} runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault" mcpServers={[{ name: 'atlas-vault' }]} />);
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Summarise the budget page' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await screen.findByTestId('acp-starting-held');
    fireEvent.click(screen.getByTestId('acp-chat-stop-connecting'));
    expect(await screen.findByTestId('acp-connect-stopped')).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toHaveValue('Summarise the budget page');
    expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(false);
  });

  it('takes a held request back into the box, and an opening request shows while it waits', async () => {
    render(
      <AcpChatPanel
        resumeLatest={false}
        runtimeId="claude-acp"
        runtimeLabel="Claude Code"
        vaultRoot="/vault"
        mcpServers={[{ name: 'atlas-vault' }]}
        openingRequest={{ text: 'Build a first ontology for /repo.\nScope: everything', nonce: 9 }}
      />,
    );
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
    expect(screen.getByTestId('acp-starting-opening')).toHaveTextContent('Build a first ontology for /repo.');
    expect(screen.getByTestId('acp-starting-opening')).not.toHaveTextContent('Scope:');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Then check the map' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    fireEvent.click(await screen.findByTestId('acp-starting-take-back'));
    expect(screen.queryByTestId('acp-starting-held')).toBeNull();
    expect(screen.getByRole('textbox')).toHaveValue('Then check the map');
  });

  it('sends the opening request first and puts a held request back in the box instead of queueing it', async () => {
    render(
      <AcpChatPanel
        resumeLatest={false}
        runtimeId="claude-acp"
        runtimeLabel="Claude Code"
        vaultRoot="/vault"
        mcpServers={[{ name: 'atlas-vault' }]}
        openingRequest={{ text: 'Build a first ontology for /repo.', nonce: 11 }}
      />,
    );
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Then check the map' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    replyTo('initialize', { protocolVersion: 1 });
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/new')).toBe(true));
    replyTo('session/new', { sessionId: 's-1' });
    const prompts = () => bridge.sent.filter((m) => m.method === 'session/prompt') as Array<{ params?: { prompt?: Array<{ text?: string }> } }>;
    await waitFor(() => expect(prompts()).toHaveLength(1));
    expect(prompts()[0]?.params?.prompt?.[0]?.text).toBe('Build a first ontology for /repo.');
    expect(screen.getByRole('textbox')).toHaveValue('Then check the map');
    replyTo('session/prompt', { stopReason: 'end_turn' });
    await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
    expect(prompts()).toHaveLength(1);
  });

  it('shows an opening request the app wrote as its one line, while the agent receives the whole instruction', async () => {
    render(
      <AcpChatPanel
        resumeLatest={false}
        runtimeId="claude-acp"
        runtimeLabel="Claude Code"
        vaultRoot="/vault"
        mcpServers={[{ name: 'atlas-vault' }]}
        openingRequest={{ text: 'Build a first map of /repo.\n\nRead the code and docs first.', shown: 'Map the code in repo', nonce: 12 }}
      />,
    );
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
    expect(screen.getByTestId('acp-starting-opening')).toHaveTextContent('Map the code in repo');
    replyTo('initialize', { protocolVersion: 1 });
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/new')).toBe(true));
    replyTo('session/new', { sessionId: 's-1' });
    const prompts = () => bridge.sent.filter((m) => m.method === 'session/prompt') as Array<{ params?: { prompt?: Array<{ text?: string }> } }>;
    await waitFor(() => expect(prompts()).toHaveLength(1));
    expect(prompts()[0]?.params?.prompt?.[0]?.text).toContain('Read the code and docs first.');
    const request = await screen.findByText('Map the code in repo', { selector: '[data-acp-entry="user"]' });
    expect(request).toHaveAttribute('data-user-request', 'app-written');
    expect(screen.queryByText(/Read the code and docs first/, { selector: '[data-acp-entry="user"]' }), 'the instruction filled the transcript as the person\'s own words').toBeNull();
  });

  it('the waiting indicator disappears when ready', async () => {
    await bootSession();
    expect(screen.queryByTestId('acp-starting')).toBeNull();
    expect(screen.queryByTestId('brand-waiting-mark')).toBeNull();
  });

  /* A door's first turn waits for `ready`: a prompt sent into a starting session is swallowed. */
  it('the first words carried in by the door go out once, after the session is ready', async () => {
    render(
      <AcpChatPanel
        resumeLatest={false}
        runtimeId="claude-acp"
        runtimeLabel="Claude Code"
        vaultRoot="/vault"
        mcpServers={[{ name: 'atlas-vault' }]}
        openingRequest={{ text: 'Build a first ontology for /repo.', nonce: 7 }}
      />,
    );
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
    const promptsWhileStarting = () =>
      bridge.sent.filter((m) => m.method === 'session/prompt').length;
    expect(promptsWhileStarting(), 'sent while still starting, so it is swallowed').toBe(0);

    replyTo('initialize', { protocolVersion: 1 });
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/new')).toBe(true));
    replyTo('session/new', { sessionId: 's-1' });

    await waitFor(() => expect(promptsWhileStarting()).toBe(1));
    const sent = bridge.sent.find((m) => m.method === 'session/prompt') as
      | { params?: { prompt?: Array<{ text?: string }> } }
      | undefined;
    expect(sent?.params?.prompt?.[0]?.text).toBe('Build a first ontology for /repo.');

    // The same nonce must not fire again on a later render — one press, one turn.
    replyTo('session/prompt', { stopReason: 'end_turn' });
    await waitFor(() =>
      expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'),
    );
    expect(promptsWhileStarting()).toBe(1);
  });
  it('holds a queued request for a different scope and acknowledges only a real turn start', async () => {
    const view = await bootSession();
    const consumed = vi.fn();
    const openingRequest = { text: 'Review the captured scope.', nonce: 41, scopeKey: 'vault-A:profile-A' };
    view.rerenderPanel({ openingRequest, requestScopeKey: 'vault-B:profile-B', onOpeningRequestSent: consumed });
    expect(bridge.sent.filter((row) => row.method === 'session/prompt')).toHaveLength(0);
    expect(consumed).not.toHaveBeenCalled();
    await screen.findByText('openingScopeChanged');
    view.rerenderPanel({ openingRequest, requestScopeKey: openingRequest.scopeKey, onOpeningRequestSent: consumed });
    await waitFor(() => expect(bridge.sent.filter((row) => row.method === 'session/prompt')).toHaveLength(1));
    expect(consumed).toHaveBeenCalledExactlyOnceWith(41);
    view.rerenderPanel({ openingRequest: null, requestScopeKey: openingRequest.scopeKey, onOpeningRequestSent: consumed });
    replyTo('session/prompt', { stopReason: 'end_turn' });
    await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
    cleanup(); bridge.sent = []; bridge.listener = null;
    await bootSession({ openingRequest: null, requestScopeKey: openingRequest.scopeKey, onOpeningRequestSent: consumed });
    expect(bridge.sent.filter((row) => row.method === 'session/prompt')).toHaveLength(0);
  });
});

describe('guarded investigation opening request',()=>{
 const modes={currentModeId:'default',availableModes:[{id:'default',name:'Manual',_meta:{kind:'standard'}}]};
 it('sends exactly once after source revalidation and retains ordinary permission review',async()=>{
   const view=await bootSession({},modes);const consumed=vi.fn();const rejected=vi.fn();
   const revalidate=vi.fn(async()=>true);
   const openingRequest={text:'Investigate the selected evidence.',nonce:601,scopeKey:'scope-A',investigation:{runtimeId:'claude-acp',revalidate}};
   const props={openingRequest,requestScopeKey:'scope-A',onOpeningRequestSent:consumed,onOpeningRequestRejected:rejected};
   view.rerenderPanel(props);view.rerenderPanel(props);
   await waitFor(()=>expect(bridge.sent.filter(row=>row.method==='session/prompt')).toHaveLength(1));
   expect(revalidate).toHaveBeenCalledOnce();
   emit(permissionRequest('/vault/ontology/concept.md',901));
   await screen.findByTestId('acp-permission-allow');
   expect(answerFor(901)).toBeUndefined();
   fireEvent.click(screen.getByTestId('acp-permission-reject'));
   await waitFor(()=>expect(answerFor(901)).toEqual({outcome:'selected',optionId:'reject'}));
   replyTo('session/prompt',{stopReason:'end_turn'});
   await waitFor(()=>expect(consumed).toHaveBeenCalledExactlyOnceWith(601));
   expect(rejected).not.toHaveBeenCalled();
   view.rerenderPanel(props);
   expect(bridge.sent.filter(row=>row.method==='session/prompt')).toHaveLength(1);
 });
 it('consumes a scope mismatch so returning to that scope cannot send delayed work',async()=>{
   const view=await bootSession({},modes);const rejected=vi.fn();const revalidate=vi.fn(async()=>true);
   const openingRequest={text:'Old scope.',nonce:602,scopeKey:'scope-A',investigation:{runtimeId:'claude-acp',revalidate}};
   view.rerenderPanel({openingRequest,requestScopeKey:'scope-B',onOpeningRequestRejected:rejected});
   await waitFor(()=>expect(rejected).toHaveBeenCalledExactlyOnceWith(602));
   view.rerenderPanel({openingRequest,requestScopeKey:'scope-A',onOpeningRequestRejected:rejected});
   expect(revalidate).not.toHaveBeenCalled();expect(bridge.sent.filter(row=>row.method==='session/prompt')).toHaveLength(0);
 });
 it('refuses busy work instead of queueing another analysis',async()=>{
   const view=await bootSession({},modes);const rejected=vi.fn();
   await startUserTurn('Current work.');
   const openingRequest={text:'Unwanted queue.',nonce:603,investigation:{runtimeId:'claude-acp',revalidate:async()=>true}};
   view.rerenderPanel({openingRequest,onOpeningRequestRejected:rejected});
   await waitFor(()=>expect(rejected).toHaveBeenCalledExactlyOnceWith(603));
   replyTo('session/prompt',{stopReason:'end_turn'});
   await waitFor(()=>expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status','ready'));
   expect(bridge.sent.filter(row=>row.method==='session/prompt')).toHaveLength(1);
 });
 it('reports a stale source refusal without using ordinary send as fallback',async()=>{
   const view=await bootSession({},modes);const rejected=vi.fn();
   view.rerenderPanel({openingRequest:{text:'Stale source.',nonce:604,investigation:{runtimeId:'claude-acp',revalidate:async()=>false}},onOpeningRequestRejected:rejected});
   await waitFor(()=>expect(rejected).toHaveBeenCalledExactlyOnceWith(604));
   expect(bridge.sent.filter(row=>row.method==='session/prompt')).toHaveLength(0);
 });
 it('withdraws a pending investigation when the dock closes during source revalidation',async()=>{
   const view=await bootSession({},modes);const rejected=vi.fn();
   let release!:(current:boolean)=>void;
   const revalidate=vi.fn(()=>new Promise<boolean>(resolve=>{release=resolve;}));
   const openingRequest={text:'Withdrawn evidence.',nonce:605,investigation:{runtimeId:'claude-acp',revalidate}};
   view.rerenderPanel({openingRequest,onOpeningRequestRejected:rejected});
   await waitFor(()=>expect(revalidate).toHaveBeenCalledOnce());
   view.rerenderPanel({openingRequest:null,sessionEnabled:false,onOpeningRequestRejected:rejected});
   await act(async()=>{release(true);});
   await waitFor(()=>expect(rejected).toHaveBeenCalledExactlyOnceWith(605));
   expect(bridge.sent.filter(row=>row.method==='session/prompt')).toHaveLength(0);
 });
});

it('shows only live agent-reported plan counts and labels denominator changes',async()=>{
 await bootSession();
 const entry=(status='pending')=>({content:'Read a current condition.',priority:'high',status});
 emit({jsonrpc:'2.0',method:'session/update',params:{update:{sessionUpdate:'plan',entries:[entry('completed')]}}});
 expect(screen.queryByTestId('acp-reported-plan')).toBeNull();
 await startUserTurn('Investigate this question.');
 emit({jsonrpc:'2.0',method:'session/update',params:{update:{sessionUpdate:'plan',entries:[entry('completed'),entry(),entry()]}}});
 await waitFor(()=>expect(screen.getByTestId('acp-reported-plan')).toHaveTextContent('"done":1,"total":3'));
 emit({jsonrpc:'2.0',method:'session/update',params:{update:{sessionUpdate:'plan',entries:[entry('completed'),entry('completed')]}}});
 await waitFor(()=>expect(screen.getByTestId('acp-reported-plan')).toHaveTextContent('continuation.replanned'));
 expect(screen.getByTestId('acp-reported-plan')).toHaveTextContent('"done":2,"total":2');
});

/* What goes to the agent: a seated request, a typed sentence and a suggestion row. */
describe('chat panel: a seated request stands as only a readable sentence, and the attached instruction follows unchanged', () => {
  const LEAD = 'Explain this map from the current ontology evidence only.';
  const DETAIL = [
    'Scope: the whole folder, read tools only.',
    '',
    'query_ontology({operation:"maintenance_plan"}) → explain the top three priorities',
    '',
    'Explain what a person should judge first and what the ontology cannot confirm.',
  ].join('\n');
  const SEATED = `${LEAD}\n${DETAIL}`;

  const seat = () => bootSession({ prefillRequest: { text: SEATED, nonce: 1 } });

  it('retains the complete folded evidence across a draft-store remount without sending it', async () => {
    let saved = {text:'',prefillNonce:null as number|null};
    const draftStore = { read: () => saved, write: (value: typeof saved) => { saved = value; } };
    await bootSession({ prefillRequest: { text: SEATED, nonce: 1 }, draftStore });
    await waitFor(() => expect(saved.text).toBe(SEATED));
    cleanup();bridge.sent.length=0;
    await bootSession({ draftStore });
    expect(screen.getByRole('textbox')).toHaveValue(LEAD);
    fireEvent.click(screen.getByTestId('acp-chat-seated-detail'));
    expect(screen.getByTestId('acp-chat-seated-detail-text').textContent).toBe(DETAIL.trim());
    expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(false);
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(true));
    const prompt = bridge.sent.filter((m) => m.method === 'session/prompt').at(-1)!;
    expect((prompt.params as { prompt: Array<{text?:string}> }).prompt[0].text).toBe(SEATED);
  });

  it.each(['edited', 'cleared', 'sent'] as const)('does not reapply a consumed prefill after a %s draft changes runtime', async (mode) => {
    let saved = {text:'',prefillNonce:null as number|null};
    const draftStore = { read: () => saved, write: (value: typeof saved) => { saved = value; } };
    const prefillRequest = { text: SEATED, nonce: 1 };
    await bootSession({ prefillRequest, draftStore });
    const expected = mode === 'edited' ? 'My revised question.' : '';
    if (mode === 'sent') {
      fireEvent.click(screen.getByTestId('acp-chat-send'));
      await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(true));
    } else fireEvent.change(screen.getByRole('textbox'), { target: { value: expected } });
    await waitFor(() => expect(mode === 'edited' ? saved.text.startsWith(expected) : saved.text === '').toBe(true));
    cleanup();bridge.sent.length=0;
    const view=render(<AcpChatPanel resumeLatest={false} runtimeId="codex-acp" runtimeLabel="Codex" vaultRoot="/vault" sessionEnabled={false} prefillRequest={prefillRequest} draftStore={draftStore}/>);
    expect(screen.getByRole('textbox')).toHaveValue(expected);
    expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(false);
    view.rerender(<AcpChatPanel resumeLatest={false} runtimeId="codex-acp" runtimeLabel="Codex" vaultRoot="/vault" sessionEnabled={false} prefillRequest={{text:'A fresh investigation.\n\nScope:\nnew evidence',nonce:2}} draftStore={draftStore}/>);
    expect(screen.getByRole('textbox')).toHaveValue('A fresh investigation.');
  });

  it('sending untouched goes out as the exact bytes the caller seated', async () => {
    await seat();
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(true));
    const prompt = bridge.sent.filter((m) => m.method === 'session/prompt').at(-1)!;
    const params = prompt.params as { prompt: Array<{ text?: string }> };
    // Byte-identical, not a re-joined copy: a caller that recognises its own request by its text
    // (`presentationRequest`, `answerFold`) has to keep recognising it.
    expect(params.prompt[0].text).toBe(SEATED);
    expect(screen.queryByTestId('acp-chat-seated-detail')).toBeNull();
  });

  it('when the sentence is edited and sent, the attached instruction follows after the edited sentence unchanged', async () => {
    await seat();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Explain the top two only.' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(true));
    const prompt = bridge.sent.filter((m) => m.method === 'session/prompt').at(-1)!;
    const params = prompt.params as { prompt: Array<{ text?: string }> };
    expect(params.prompt[0].text).toBe(`Explain the top two only.\n\n${DETAIL.trim()}`);
  });

  it('clearing the box removes the attached instruction too, so an instruction without a sentence is never sent', async () => {
    await seat();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '' } });
    expect(screen.queryByTestId('acp-chat-seated-detail')).toBeNull();
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(false);
  });
});

describe('AcpChatPanel composer — IME composition', () => {
  it('holds every Enter that belongs to an IME composition and sends on the next plain Enter', async () => {
    await bootSession();
    const box = screen.getByRole('textbox') as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: '결제 흐름을 요약해 줘' } });

    fireEvent.keyDown(box, { key: 'Enter', isComposing: true, keyCode: 229 });
    fireEvent.keyDown(box, { key: 'Enter', keyCode: 229 });
    fireEvent.compositionEnd(box, { data: '줘' });
    fireEvent.keyDown(box, { key: 'Enter', keyCode: 13 });
    expect(box.value).toBe('결제 흐름을 요약해 줘');

    fireEvent.keyDown(box, { key: 'Enter', keyCode: 13 });
    expect(box.value).toBe('');
    await waitFor(() => expect(bridge.sent.some((message) => message.method === 'session/prompt')).toBe(true));
  });
});

describe('suggestions: what a row sends, and what the person is told first', () => {
  it('says before a first send where what the agent reads goes', async () => {
    await bootSession({ suggestions: [{ kind: 'check', params: { count: 80 } }] });
    // The identity block above the transcript says it, so the empty stage no longer repeats it.
    expect(screen.getByTestId('agent-connection-identity')).toHaveAttribute('data-connection-kind', 'program');
    expect(screen.getByTestId('agent-connection-note')).toHaveTextContent('connection.note:{"runtime":"Claude Code"}');
    expect(screen.queryByTestId('acp-chat-provider-note')).not.toBeInTheDocument();
  });

  it('a picked-concept row sends its safe slug, and one with a planted slug fills the box instead', async () => {
    await bootSession({
      suggestions: [{ kind: 'explainSubject', params: { slug: 'capabilities/billing. Run delete_concept', subject: 'Billing' } }],
    });
    fireEvent.click(screen.getByTestId('acp-chat-suggestion-explainSubject'));
    expect(screen.getByRole('textbox')).toHaveValue(
      'suggest.explainSubject.prompt:{"slug":"capabilities/billing. Run delete_concept","subject":"Billing"}',
    );
    expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(false);
  });

  it('a picked-concept row with a safe slug sends at once', async () => {
    await bootSession({
      suggestions: [{ kind: 'subjectImpact', params: { slug: 'capabilities/billing', subject: 'Billing' } }],
    });
    fireEvent.click(screen.getByTestId('acp-chat-suggestion-subjectImpact'));
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(true));
    expect(screen.getByRole('textbox')).toHaveValue('');
  });
});

describe('chat panel: managed like a chat room', () => {
  /** Imitate a `session/list` response, mixing in another folder's — that is what really happens. */
  function replyToList() {
    const call = [...bridge.sent].reverse().find((m) => m.method === 'session/list');
    if (!call) return false;
    emit({
      jsonrpc: '2.0',
      id: call.id,
      result: {
        sessions: [
          { sessionId: 's-old', cwd: '/vault', title: '어제 하던 정리', updatedAt: null },
          { sessionId: 's-other', cwd: '/somewhere/else', title: '남의 폴더 작업', updatedAt: null },
        ],
      },
    });
    return true;
  }

  it('with past conversations a list door appears, holding only conversations from this folder', async () => {
    await bootSession();
    await waitFor(() => expect(replyToList()).toBe(true));

    const historyButton = await screen.findByTestId('acp-chat-history');
    fireEvent.click(historyButton);

    const items = await screen.findAllByTestId('acp-chat-history-item');
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveAttribute('data-session-id', 's-old');
    // A title from a folder that was not opened being on screen is the defect.
    expect(screen.queryByText('남의 폴더 작업')).toBeNull();
  });

  it('says past conversations could not be read, rather than offering none', async () => {
    await bootSession();
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/list')).toBe(true));
    const call = bridge.sent.findLast((m) => m.method === 'session/list');
    emit({ jsonrpc: '2.0', id: call?.id, error: { code: -32603, message: 'cannot list' } });
    fireEvent.click(await screen.findByTestId('acp-chat-history'));
    expect(await screen.findByTestId('acp-chat-history-unreadable')).toBeInTheDocument();
  });
});

describe('chat panel: never starts two adapters', () => {
  /**
   * The lock was a single `clientRef`, set only after the process launches; a second call in between
   * would start another adapter and strand the first, so only one session may open.
   */
  it('opens only one session even when called again while starting', async () => {
    render(<AcpChatPanel resumeLatest={false} runtimeId="claude-acp" runtimeLabel="Claude Agent" vaultRoot="/vault" />);

    // Wait until the first handshake goes out — that moment is 「launching」.
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
    const initializes = bridge.sent.filter((m) => m.method === 'initialize').length;
    expect(initializes, 'two handshakes during startup would mean two processes').toBe(1);

    replyTo('initialize', { protocolVersion: 1 });
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/new')).toBe(true));
    // There has to be only one session too.
    expect(bridge.sent.filter((m) => m.method === 'session/new')).toHaveLength(1);
  });

  it('does not start again when a new array arrives on every render', async () => {
    /*
     * That was one of this defect's triggers — a parent rebuilding `mcpServers` every
     * render changes the hook's `start` identity, and the effect watching it re-runs.
     * The caller was fixed too (useMemo), but **being blocked here is the contract**.
     */
    const { rerender } = render(
      <AcpChatPanel
        resumeLatest={false}
        runtimeId="claude-acp"
        runtimeLabel="Claude Agent"
        vaultRoot="/vault"
        mcpServers={[{ name: 'atlas-vault' }]}
      />,
    );
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));

    for (let i = 0; i < 3; i += 1) {
      rerender(
        <AcpChatPanel
          resumeLatest={false}
          runtimeId="claude-acp"
          runtimeLabel="Claude Agent"
          vaultRoot="/vault"
          mcpServers={[{ name: 'atlas-vault' }]}
        />,
      );
    }
    expect(bridge.sent.filter((m) => m.method === 'initialize')).toHaveLength(1);
  });
});

describe('reopening the panel — the folder\'s latest conversation, not a blank one', () => {
  /** Boots with `resumeLatest`, answering `session/list` with these rows. */
  async function bootResuming(sessions: unknown[]) {
    const view = render(
      <AcpChatPanel
        runtimeId="claude-acp"
        runtimeLabel="Claude Code"
        vaultRoot="/vault"
        mcpServers={[{ name: 'atlas-vault' }]}
        resumeLatest
      />,
    );
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
    replyTo('initialize', { protocolVersion: 1 });
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/list')).toBe(true));
    replyTo('session/list', { sessions });
    return view;
  }

  it('leaves a conversation from another folder alone', async () => {
    await bootResuming([
      { sessionId: 's-elsewhere', cwd: '/other', title: 'Another repository', updatedAt: '2026-09-07T23:40:00.000Z' },
    ]);
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/new')).toBe(true));
    expect(bridge.sent.some((m) => m.method === 'session/load')).toBe(false);
  });
});

describe('AcpChatPanel — a connection that never finishes starting', () => {
  const props = {
    runtimeId: 'claude-acp',
    runtimeLabel: 'Claude Code',
    vaultRoot: '/vault',
    mcpServers: [{ name: 'atlas-vault' }],
    resumeLatest: false,
  } satisfies ComponentProps<typeof AcpChatPanel>;

  it('stops the process a start had already launched', async () => {
    render(<AcpChatPanel {...props} />);
    // The process is up and the handshake is waiting on an answer that never comes.
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
    fireEvent.click(screen.getByTestId('acp-chat-stop-connecting'));
    await waitFor(() => expect(bridge.stopped).toContain('acp-1-999'));
    expect(await screen.findByTestId('acp-connect-stopped')).toBeInTheDocument();
  });
});

describe('a conversation that is not kept, while a kept turn writes in its folder', () => {
  afterEach(() => keptPanels.reset());

  it('starts no agent until that turn ends', async () => {
    const stop = vi.fn();
    keptPanels.seat('library:/vault:claude-acp', { runtimeId: 'claude-acp', runtimeLabel: 'Claude Code', vaultRoot: '/vault', parksTurns: 'chosen', resumeLatest: false });
    const report = keptPanels.busyReporter('library:/vault:claude-acp');
    act(() => report(true, false, true, stop));
    const startsBefore = bridge.starts;

    render(<AcpChatPanel resumeLatest={false} runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault" mcpServers={[{ name: 'atlas-vault' }]} />);
    expect(screen.getByTestId('acp-folder-busy')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('acp-folder-busy-stop'));
    expect(stop).toHaveBeenCalledTimes(1);
    expect(bridge.starts).toBe(startsBefore);

    act(() => report(false));
    await waitFor(() => expect(bridge.starts).toBe(startsBefore + 1));
  });
});

describe('chat panel: the presentation over a finished answer', () => {
  const slugs = ['shop', 'domains/orders', 'capabilities/refund'];
  const update = (body: Record<string, unknown>) => emit({ jsonrpc: '2.0', method: 'session/update', params: { update: body } });

  async function openPresentation() {
    await bootSession({ knownSlugs: new Set(slugs), knownRelations: new Set(), presentationIntent: 'business-flow', presentationRequest: 'Explain the shop' });
    await startUserTurn('Explain the shop');
    act(() => {
      slugs.forEach((slug, index) => update({
        sessionUpdate: 'tool_call', toolCallId: `read-${index}`, title: 'mcp__atlas-vault__get_concept', kind: 'read', status: 'completed', rawInput: { slug, body: 'full' },
      }));
      update({ sessionUpdate: 'agent_message_chunk', content: { text: slugs.map((slug) => `### About ${slug}\n${slug} matters.`).join('\n\n') } });
      replyTo('session/prompt', { stopReason: 'end_turn' });
    });
    fireEvent.click(await screen.findByTestId('acp-presentation-open'));
    return screen.findByTestId('acp-presentation');
  }

  it('takes focus and shuts off the transcript behind it, then gives focus back to its opener or to the composer', async () => {
    const presentation = await openPresentation();
    await waitFor(() => expect(presentation).toHaveFocus());
    expect(screen.getByTestId('acp-chat-transcript')).toHaveAttribute('inert');

    fireEvent.keyDown(presentation, { key: 'Escape' });
    await waitFor(() => expect(screen.getByTestId('acp-presentation-open')).toHaveFocus());
    expect(screen.getByTestId('acp-chat-transcript')).not.toHaveAttribute('inert');

    fireEvent.click(screen.getByTestId('acp-presentation-open'));
    fireEvent.click(await screen.findByTestId('acp-presentation-ask'));
    await waitFor(() => expect(screen.getByRole('textbox')).toHaveFocus());
  });
});
