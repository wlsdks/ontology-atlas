/**
 * Which requests the permission card stops, which pass on the vault verdict, and how it is
 * answered; what the panel says when a conversation's mode leaves the gate.
 * The fake agent and boot helpers live in `tests/helpers/acp-chat-panel-harness.tsx`.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  answerFor,
  bootSession,
  bridge,
  emit,
  mcpPermissionRequest,
  permissionRequest,
  replyTo,
  resetPanelHarness,
  sendTurn,
  startUserTurn,
  undo,
  waitFor,
} from '@/tests/helpers/acp-chat-panel-harness';
import { TURN_SILENCE_LIMIT_MS } from '@/features/acp-session/model/turn-liveness';
import { chatWaits } from '@/features/agent-attention';
import { writeAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';
import { AcpChatPanel } from './AcpChatPanel';

afterEach(resetPanelHarness);

const toolUpdate = (sessionUpdate: 'tool_call' | 'tool_call_update', fields: Record<string, unknown>) => ({
  jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's-1', update: { sessionUpdate, toolCallId: 'w-1', ...fields } },
});

describe('chat panel: draws only what happened', () => {
  const inFolderEdit = (id: number) => ({
    jsonrpc: '2.0', id, method: 'session/request_permission',
    params: {
      sessionId: 's-1',
      options: [{ kind: 'reject_once', name: 'Deny', optionId: 'reject' }, { kind: 'allow_once', name: 'Allow', optionId: 'allow' }],
      toolCall: { toolCallId: `edit-${id}`, title: 'Edit', kind: 'edit', rawInput: { file_path: '/vault/capabilities/refund.md' } },
    },
  });

  it('applies an in-folder Markdown edit without a card once undo is ready, and says it was applied without review', async () => {
    undo.ready = true;
    try {
      await bootSession();
      await sendTurn('Tidy the refund notes.');
      bridge.verdict = 'allow-inside-vault';
      act(() => emit(inFolderEdit(77)));
      await waitFor(() => expect(bridge.sent.find((m) => m.id === 77)).toMatchObject({ result: { outcome: { optionId: 'allow' } } }));
      expect(screen.getByText('notice.appliedWithoutReview:{"target":"refund.md"}')).toBeInTheDocument();
      expect(screen.queryByTestId('acp-permission-card')).toBeNull();
    } finally {
      undo.ready = false;
    }
  });

  it('shows the card while undo is not ready, with one line saying why', async () => {
    await bootSession();
    await sendTurn('Tidy the refund notes.');
    bridge.verdict = 'allow-inside-vault';
    act(() => emit(inFolderEdit(78)));
    await waitFor(() => expect(screen.getByTestId('acp-permission-card')).toBeInTheDocument());
    expect(screen.getAllByText('notice.undoNotReady')).toHaveLength(1);
    expect(bridge.sent.find((m) => m.id === 78)).toBeUndefined();
  });

  it('shows the card again when Ask before every write is on', async () => {
    undo.ready = true;
    writeAskBeforeEveryWrite(true);
    try {
      await bootSession();
      await sendTurn('Tidy the refund notes.');
      bridge.verdict = 'allow-inside-vault';
      act(() => emit(inFolderEdit(79)));
      await waitFor(() => expect(screen.getByTestId('acp-permission-card')).toBeInTheDocument());
      expect(screen.queryByText('notice.undoNotReady')).toBeNull();
      expect(bridge.sent.find((m) => m.id === 79)).toBeUndefined();
    } finally {
      undo.ready = false;
    }
  });

});

describe('chat panel: the permission card really blocks', () => {
  it('a read tool of the vault we installed is not blocked even without a path', async () => {
    await bootSession();
    emit(mcpPermissionRequest('mcp__atlas-vault__list_concepts'));

    await waitFor(() => expect(answerFor(78)).toEqual({ outcome: 'selected', optionId: 'allow' }));
    // A read does not raise the card — a person is not blocked on every lookup mid-conversation.
    expect(screen.queryByTestId('acp-permission-card')).toBeNull();
  });

  it('a write tool of our vault shows the change proposal even without a path and waits for the answer', async () => {
    await bootSession();
    await startUserTurn('새 개념을 추가해줘');
    emit(
      mcpPermissionRequest('mcp__atlas-vault__add_concept', 83, {
        slug: 'capabilities/contextual-editing',
        kind: 'capability',
        title: 'Contextual Meaning Editing',
        domain: 'domains/graph-modeling',
      }),
    );

    fireEvent.click(await screen.findByTestId('task-review-depth-details'));
    await waitFor(() => expect(screen.getByTestId('acp-ontology-change-review')).toBeInTheDocument());
    expect(answerFor(83), 'the ACP session must not continue before a person answers').toBeUndefined();
    expect(screen.getByText('capabilities/contextual-editing')).toBeInTheDocument();
    expect(screen.getByText('Contextual Meaning Editing')).toBeInTheDocument();
    expect(screen.queryByTestId('acp-permission-allow-always')).toBeNull();
  });

  it('**even our own tool is asked about when the path is outside the vault**, because the name is not a pass', async () => {
    /*
     * `absorb_document` edits the source file relative to the repository root, not the vault, so a name
     * starting with `mcp__atlas-vault__` must not skip the path check.
     */
    bridge.verdict = 'ask';
    await bootSession();
    await startUserTurn('외부 문서를 흡수해줘');
    emit({
      jsonrpc: '2.0',
      id: 81,
      method: 'session/request_permission',
      params: {
        sessionId: 's-1',
        options: [
          { kind: 'reject_once', name: 'Deny', optionId: 'reject' },
          { kind: 'allow_once', name: 'Allow Once', optionId: 'allow' },
        ],
        /* The argument is `filePath`, the name our MCP server actually uses; `file_path` would pass vacuously. */
        toolCall: {
          toolCallId: 'tc10',
          title: 'mcp__atlas-vault__absorb_document',
          kind: 'edit',
          rawInput: { filePath: '/repo/AGENTS.md', confirm: true },
        },
      },
    });

    await waitFor(() => expect(screen.getByTestId('acp-permission-card')).toBeInTheDocument());
    expect(answerFor(81)).toBeUndefined();
  });

  it('a tool that scans a folder is also asked about when outside the vault, because the argument name is `rootPath`', async () => {
    /*
     * `analyze_repo_structure` · `index_project` · `infer_imports` take a
     * **directory**, not a file. The decision is ultimately 「is this path inside the
     * vault」, and a folder answers that question too.
     */
    bridge.verdict = 'ask';
    await bootSession();
    emit({
      jsonrpc: '2.0',
      id: 82,
      method: 'session/request_permission',
      params: {
        sessionId: 's-1',
        options: [
          { kind: 'reject_once', name: 'Deny', optionId: 'reject' },
          { kind: 'allow_once', name: 'Allow Once', optionId: 'allow' },
        ],
        toolCall: {
          toolCallId: 'tc11',
          title: 'mcp__atlas-vault__analyze_repo_structure',
          kind: 'other',
          rawInput: { rootPath: '/somewhere/else' },
        },
      },
    });

    await waitFor(() => expect(screen.getByTestId('acp-permission-card')).toBeInTheDocument());
    expect(answerFor(82)).toBeUndefined();
  });

  it('a third-party MCP tool with no path is asked about as is', async () => {
    await bootSession();
    emit(mcpPermissionRequest('mcp__some-other-server__write_file', 79));

    // A name that is not our server has no basis for auto-allow — it has to ask.
    await waitFor(() => expect(screen.getByTestId('acp-permission-card')).toBeInTheDocument());
    expect(answerFor(79)).toBeUndefined();
  });

  it('a tool that imitates our name does not get through', async () => {
    await bootSession();
    // If something merely prefix-similar (`atlas-vault-evil`) passed, the decision would be meaningless.
    emit(mcpPermissionRequest('mcp__atlas-vault-evil__write_file', 80));

    await waitFor(() => expect(screen.getByTestId('acp-permission-card')).toBeInTheDocument());
    expect(answerFor(80)).toBeUndefined();
  });

  it('a **read** inside the vault shows no card and the app allows it on behalf of the user', async () => {
    bridge.verdict = 'allow-inside-vault';
    await bootSession();
    emit(permissionRequest('/vault/notes.md', 77, 'read'));

    await waitFor(() => expect(answerFor(77)).toBeTruthy());
    expect(bridge.verdictCalls).toEqual([
      { sessionId: 'acp-1-999', filePath: '/vault/notes.md' },
    ]);
    expect(answerFor(77)).toEqual({ outcome: 'selected', optionId: 'allow' });
    expect(screen.queryByTestId('acp-permission-card')).toBeNull();
  });

  it('even inside the vault an **edit** shows the card, because path safety and change approval are different questions', async () => {
    // Path containment must not auto-allow the edit tool on vault Markdown; that bypasses write review.
    bridge.verdict = 'allow-inside-vault';
    await bootSession();
    emit(permissionRequest('/vault/notes.md', 77, 'edit'));

    await waitFor(() => expect(screen.getByTestId('acp-permission-card')).toBeInTheDocument());
    expect(answerFor(77)).toBeUndefined();

    fireEvent.click(screen.getByTestId('acp-permission-reject'));
    await waitFor(() => expect(answerFor(77)).toEqual({ outcome: 'selected', optionId: 'reject' }));
  });

  it('a door pressed into a broken session restarts it and then sends', async () => {
    const view = await bootSession();
    act(() => bridge.exit?.(1));
    const initializesBefore = bridge.sent.filter((m) => m.method === 'initialize').length;

    view.rerenderPanel({ openingRequest: { text: 'Check the wiki again.', nonce: 3 } });

    await waitFor(() =>
      expect(bridge.sent.filter((m) => m.method === 'initialize').length).toBe(initializesBefore + 1),
    );
    replyTo('initialize', { protocolVersion: 1 });
    await waitFor(() => expect(bridge.sent.filter((m) => m.method === 'session/new').length).toBeGreaterThan(1));
    replyTo('session/new', { sessionId: 's-2' });
    await waitFor(() => {
      const prompt = [...bridge.sent].reverse().find((m) => m.method === 'session/prompt');
      expect(JSON.stringify(prompt?.params ?? {})).toContain('Check the wiki again.');
    });
  });

  it('a page written unasked is its own row, whose path opens the page, and draws no notice', async () => {
    const openPage = vi.fn();
    await bootSession({ autoDecide: () => 'wiki/handover.md', noticeActions: { openPage } });
    await sendTurn();
    emit(toolUpdate('tool_call', { title: 'Write wiki/handover.md', kind: 'edit', status: 'in_progress', rawInput: { file_path: '/vault/wiki/handover.md' } }));
    emit(permissionRequest('/vault/wiki/handover.md', 91, 'edit'));
    await waitFor(() => expect(answerFor(91)).toEqual({ outcome: 'selected', optionId: 'allow' }));
    expect(screen.queryByTestId('acp-permission-card')).toBeNull();
    const row = () => document.querySelector('[data-file-step="write-page"]');
    await waitFor(() => expect(row()).not.toBeNull());
    // Still being written: the path is named and is no press yet.
    expect(row()!.textContent).toContain('wiki/handover.md');
    expect(screen.queryByTestId('acp-chat-open-page')).toBeNull();

    emit(toolUpdate('tool_call_update', { status: 'completed' }));
    fireEvent.click(await screen.findByTestId('acp-chat-open-page'));
    expect(openPage).toHaveBeenCalledWith('wiki/handover.md');
    expect(document.querySelector('[data-notice="auto-allowed"]')).toBeNull();

    // The rule that let it through stands over the row, and its press changes the setting both ways.
    const rule = screen.getByTestId('acp-chat-wiki-rule');
    fireEvent.click(screen.getByTestId('acp-chat-wiki-rule-change'));
    expect(localStorage.getItem('library.wikiWriteMode')).toBe('ask');
    expect(rule).toHaveAttribute('data-wiki-write-mode', 'ask');
    fireEvent.click(screen.getByTestId('acp-chat-wiki-rule-change'));
    expect(localStorage.getItem('library.wikiWriteMode')).toBe('auto');
  });

  it('an unasked write whose call never arrived still says so in a sentence', async () => {
    await bootSession({ autoDecide: () => 'wiki/handover.md' });
    await sendTurn();
    emit(permissionRequest('/vault/wiki/handover.md', 92, 'edit'));
    await waitFor(() => expect(answerFor(92)).toEqual({ outcome: 'selected', optionId: 'allow' }));
    expect(document.querySelector('[data-acp-entry="notice"][data-notice="auto-allowed"]')).not.toBeNull();
  });

  /*
   * `use-rounds-runner` answers `autoDecide` with `{ reject }` outside a round's scope; the notice must
   * say it refused rather than fall through to `notice.gateOff`.
   */
  it('an automatic rejection says it rejected and names what it blocked', async () => {
    await bootSession({ autoDecide: () => ({ reject: 'wiki/out-of-scope.md' }) });
    await sendTurn();
    emit(permissionRequest('/vault/wiki/out-of-scope.md', 93, 'edit'));

    await waitFor(() => expect(document.querySelector('[data-acp-entry="notice"]')).not.toBeNull());
    const notice = document.querySelector('[data-acp-entry="notice"]')!;
    // The card never stood: the screen had already decided.
    expect(screen.queryByTestId('acp-permission-card')).toBeNull();
    // It names what it blocked…
    expect(notice.textContent).toContain('wiki/out-of-scope.md');
    // …and it is not the unrelated sentence about the folder gate being off.
    expect(notice.textContent).not.toContain('notice.gateOff');
    expect(notice.textContent).toContain('notice.autoRefused');
  });

  it('outside the vault it shows the card and sends no answer before one is given', async () => {
    await bootSession();
    emit(permissionRequest('/somewhere/else.md'));

    await waitFor(() => expect(screen.getByTestId('acp-permission-card')).toBeInTheDocument());
    // This moment is the checkpoint — the agent gets no answer until the user chooses.
    expect(answerFor(77)).toBeUndefined();
    // The path is shown in full, untruncated — that is the basis for the judgement.
    expect(screen.getByTestId('acp-permission-path')).toHaveTextContent('/somewhere/else.md');
  });

  it('pressing decline delivers the rejection and the card disappears', async () => {
    await bootSession();
    emit(permissionRequest('/somewhere/else.md'));
    await waitFor(() => expect(screen.getByTestId('acp-permission-card')).toBeInTheDocument());

    fireEvent.click(screen.getByTestId('acp-permission-reject'));
    await waitFor(() => expect(answerFor(77)).toEqual({ outcome: 'selected', optionId: 'reject' }));
    /*
     * The card does **not** disappear immediately — it stays while the exit animation
     * runs. Being pressable during that window would send the answer twice, so it has
     * to be blocked with `inert` (the `Surface` contract). The disappearance itself
     * happens with time, so what is measured here is **whether it is blocked**.
     */
    const card = screen.queryByTestId('acp-permission-card');
    if (card) {
      expect(card.closest('[inert]'), 'the exiting card can still be pressed').not.toBeNull();
    }
    await waitFor(() => expect(screen.queryByTestId('acp-permission-card')).toBeNull());
  });

  it('pressing allow once allows only that one time', async () => {
    await bootSession();
    emit(permissionRequest('/somewhere/else.md'));
    await waitFor(() => expect(screen.getByTestId('acp-permission-card')).toBeInTheDocument());

    // Wait for the card itself: `previews` updates before the permission card mounts on a later render.
    fireEvent.click(await screen.findByTestId('acp-permission-allow'));
    await waitFor(() => expect(answerFor(77)).toEqual({ outcome: 'selected', optionId: 'allow' }));
  });

  it('the card has no close X, because if it can be dismissed without answering it is not a gate', async () => {
    await bootSession();
    emit(permissionRequest('/somewhere/else.md'));
    const card = await screen.findByTestId('acp-permission-card');

    const buttons = [...card.querySelectorAll('button')].map((b) => b.getAttribute('data-testid'));
    expect(buttons).toEqual([
      'acp-permission-reject',
      'acp-permission-allow',
      'acp-permission-allow-always',
    ]);
  });

  it('allow for this whole folder does not carry the same weight as the primary action', async () => {
    // This option widens the boundary wholesale in one click. At the same size as the
    // other two, people pick the easiest one.
    await bootSession();
    emit(permissionRequest('/somewhere/else.md'));
    await screen.findByTestId('acp-permission-card');

    const always = screen.getByTestId('acp-permission-allow-always');
    const allow = screen.getByTestId('acp-permission-allow');
    expect(always.className).not.toEqual(allow.className);
    // It sits in a different group from the primary action buttons.
    expect(always.parentElement).not.toBe(allow.parentElement);
  });
});

describe('chat panel: Running answers the open request through the card\'s own answer', () => {
  it('a read outside the folder is answered once with its own allow_once, and the card goes', async () => {
    await bootSession();
    emit(permissionRequest('/somewhere/else.md', 91, 'read'));
    await waitFor(() => expect(chatWaits.read().get('s-1:91')?.answer).toEqual({ kind: 'outsideAccess', path: '/somewhere/else.md' }));

    act(() => expect(chatWaits.respond('s-1:91', 'allow_once')).toBe('sent'));
    await waitFor(() => expect(answerFor(91)).toEqual({ outcome: 'selected', optionId: 'allow' }));
    expect(bridge.sent.filter((m) => m.id === 91 && 'result' in m)).toHaveLength(1);
    await waitFor(() => expect(chatWaits.read().has('s-1:91')).toBe(false));
    expect(chatWaits.respond('s-1:91', 'allow_once')).toBe('answeredThere');
    await waitFor(() => expect(screen.queryByTestId('acp-permission-card')).toBeNull());
  });

  it('a command is published with what it runs, and Deny sends its reject_once', async () => {
    await bootSession();
    emit({
      jsonrpc: '2.0', id: 90, method: 'session/request_permission',
      params: {
        sessionId: 's-1',
        options: [
          { kind: 'allow_always', name: 'Always', optionId: 'allow_always' },
          { kind: 'reject_once', name: 'Deny', optionId: 'reject' },
          { kind: 'allow_once', name: 'Allow Once', optionId: 'allow' },
        ],
        toolCall: { toolCallId: 'tc-cmd', title: 'git push origin', kind: 'execute', rawInput: { command: 'git push origin', cwd: '/code' } },
      },
    });
    await waitFor(() => expect(chatWaits.read().get('s-1:90')?.answer).toEqual({ kind: 'command', command: 'git push origin', cwd: '/code' }));
    act(() => expect(chatWaits.respond('s-1:90', 'reject_once')).toBe('sent'));
    await waitFor(() => expect(answerFor(90)).toEqual({ outcome: 'selected', optionId: 'reject' }));
  });

  it.each(['card', 'running'] as const)('a refusal pressed on the %s marks the transcript row the same way', async (where) => {
    const id = where === 'card' ? 93 : 94;
    await bootSession();
    await startUserTurn('Push the branch.');
    act(() => emit({
      jsonrpc: '2.0', method: 'session/update',
      params: { sessionId: 's-1', update: { sessionUpdate: 'tool_call', toolCallId: `tc-${id}`, title: 'git push origin', kind: 'execute', status: 'pending', rawInput: { command: 'git push origin' } } },
    }));
    emit({
      jsonrpc: '2.0', id, method: 'session/request_permission',
      params: {
        sessionId: 's-1',
        options: [{ kind: 'reject_once', name: 'Deny', optionId: 'reject' }, { kind: 'allow_once', name: 'Allow Once', optionId: 'allow' }],
        toolCall: { toolCallId: `tc-${id}`, title: 'git push origin', kind: 'execute', rawInput: { command: 'git push origin' } },
      },
    });
    await waitFor(() => expect(chatWaits.read().get(`s-1:${id}`)?.answer?.kind).toBe('command'));
    if (where === 'card') fireEvent.click(await screen.findByTestId('acp-permission-reject'));
    else act(() => expect(chatWaits.respond(`s-1:${id}`, 'reject_once')).toBe('sent'));
    await waitFor(() => expect(answerFor(id)).toEqual({ outcome: 'selected', optionId: 'reject' }));
    await waitFor(() => expect(document.querySelector('[data-tool-outcome="declined"]')).not.toBeNull());
  });

  it('a press on Running in the frame after the card answered says it was answered there', async () => {
    await bootSession();
    emit(permissionRequest('/somewhere/else.md', 95, 'read'));
    await waitFor(() => expect(chatWaits.read().get('s-1:95')?.answer?.kind).toBe('outsideAccess'));
    let fromRunning: string | undefined;
    act(() => {
      fireEvent.click(screen.getByTestId('acp-permission-allow'));
      fromRunning = chatWaits.respond('s-1:95', 'reject_once');
    });
    expect(fromRunning).toBe('answeredThere');
    await waitFor(() => expect(answerFor(95)).toEqual({ outcome: 'selected', optionId: 'allow' }));
    expect(bridge.sent.filter((m) => m.id === 95 && 'result' in m)).toHaveLength(1);
  });

  it('a turn that would end if answered away from its screen is opened there, and its own card still answers it', async () => {
    await bootSession({ parksTurns: 'chosen' });
    await startUserTurn('Refresh this page.');
    emit(permissionRequest('/somewhere/else.md', 96, 'read'));
    // Every request is published to open there until its card can allow it, so the card is ready first.
    await waitFor(() => expect(screen.getByTestId('acp-permission-allow')).toBeEnabled());
    expect(chatWaits.read().get('s-1:96')?.answer).toEqual({ kind: 'openThere' });
    expect(chatWaits.respond('s-1:96', 'allow_once')).toBe('answeredThere');
    expect(answerFor(96)).toBeUndefined();
    fireEvent.click(await screen.findByTestId('acp-permission-allow'));
    await waitFor(() => expect(answerFor(96)).toEqual({ outcome: 'selected', optionId: 'allow' }));
  });

  it.each([
    ['a map turn', 97, {}],
    ['a Library turn chosen to outlive its screen', 98, { parksTurns: 'chosen', turnOutlivesScreen: () => true }],
    ['a read-only Library turn', 99, { parksTurns: 'chosen', turnReadOnly: () => true }],
  ] as const)('%s runs on without its screen, so it is answered in place', async (_whose, id, props) => {
    await bootSession(props);
    await startUserTurn('Look at the shop.');
    emit(permissionRequest('/somewhere/else.md', id, 'read'));
    await waitFor(() => expect(chatWaits.read().get(`s-1:${id}`)?.answer).toEqual({ kind: 'outsideAccess', path: '/somewhere/else.md' }));
    act(() => expect(chatWaits.respond(`s-1:${id}`, 'allow_once')).toBe('sent'));
    await waitFor(() => expect(answerFor(id)).toEqual({ outcome: 'selected', optionId: 'allow' }));
  });

  it('a write is opened there: Running has nothing to send', async () => {
    await bootSession();
    emit(permissionRequest('/somewhere/else.md', 92));
    await waitFor(() => expect(chatWaits.read().get('s-1:92')?.answer).toEqual({ kind: 'openThere' }));
    expect(chatWaits.respond('s-1:92', 'allow_once')).toBe('answeredThere');
    expect(answerFor(92)).toBeUndefined();
    expect(screen.getByTestId('acp-permission-card')).toBeInTheDocument();
  });
});

describe('permission card: must be impossible to miss', () => {
  it('when the card appears **focus moves into it**, onto the reject side', async () => {
    /* Focus goes to reject, not allow, so a key press to move past cannot land on the irreversible side. */
    bridge.verdict = 'ask';
    await bootSession();
    emit(permissionRequest('/somewhere/else/notes.md'));

    const card = await screen.findByTestId('acp-permission-card');
    await waitFor(() =>
      expect(card.contains(document.activeElement), 'focus is outside the card').toBe(true),
    );
    expect(document.activeElement).toBe(screen.getByTestId('acp-permission-reject'));
    // The other thing the role promises — a body that reads out what is being asked.
    expect(card.getAttribute('aria-describedby')).toBe('acp-permission-body');
  });
});

describe('chat panel: a conversation that left the gate says so', () => {
  it('a work mode that was never measured does not look safe', async () => {
    render(
      <AcpChatPanel
        resumeLatest={false}
        runtimeId="claude-acp"
        runtimeLabel="Claude Code"
        vaultRoot="/vault"
        mcpServers={[{ name: 'atlas-vault' }]}
      />,
    );
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
    replyTo('initialize', { protocolVersion: 1 });
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/new')).toBe(true));
    replyTo('session/new', {
      sessionId: 's-1',
      modes: {
        currentModeId: 'default',
        availableModes: [
          { id: 'default', name: 'Default' },
          { id: 'turbo-yolo', name: 'Turbo' },
        ],
      },
    });
    await waitFor(() =>
      expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'),
    );

    fireEvent.click(screen.getByTestId('acp-chat-mode'));
    expect(screen.getByText('modeUnverified:{"name":"Turbo"}')).toBeInTheDocument();
    expect(screen.getByText('modeUnverifiedHint')).toBeInTheDocument();
  });

  it('names the mode the tool moved this conversation into', async () => {
    /*
     * The sentence has to point at something the person can find in the tool itself, so the mode id
     * travels into the copy verbatim. Without the mode in the interpolation the line reads as a
     * general warning and the reader has no way to tell which mode to leave.
     *
     * `mcpServers` here carries no `OATLAS_WRITE_CONSENT`, which is the real shape for a
     * config-isolated runtime — so the variant without the server-checkpoint promise is the one
     * that must render.
     */
    render(
      <AcpChatPanel
        resumeLatest={false}
        runtimeId="claude-acp"
        runtimeLabel="Claude Code"
        vaultRoot="/vault"
        mcpServers={[{ name: 'atlas-vault' }]}
      />,
    );
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
    replyTo('initialize', { protocolVersion: 1 });
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/new')).toBe(true));
    replyTo('session/new', {
      sessionId: 's-1',
      modes: {
        currentModeId: 'acceptEdits',
        availableModes: [
          { id: 'default', name: 'Manual', _meta: { kind: 'standard' } },
          { id: 'acceptEdits', name: 'Accept edits', _meta: { kind: 'standard' } },
        ],
      },
    });

    await waitFor(() => {
      const said = [...document.querySelectorAll('[data-acp-entry="notice"]')].map((n) =>
        n.getAttribute('data-notice'),
      );
      expect(said, 'the conversation opened without the gate and said nothing').toContain(
        'mode-moved',
      );
    });
    expect(screen.getByText('notice.modeMoved:{"mode":"acceptEdits"}')).toBeInTheDocument();
    // The server-checkpoint promise is not made where the checkpoint is switched off.
    expect(screen.queryByText(/notice\.modeMovedServerGate/)).toBeNull();
    // And `gate-off` keeps its own job rather than being borrowed for this.
    expect(screen.queryByText('notice.gateOff')).toBeNull();
  });

  it.each([false, true])('states profile uncertainty with server consent %s', async (serverGate) => {
    render(<AcpChatPanel resumeLatest={false} runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault"
      mcpServers={[{ name: 'atlas-vault', env: serverGate ? [{ name: 'OATLAS_WRITE_CONSENT', value: 'on' }] : [] }]} />);
    await waitFor(() => expect(bridge.sent.some(m => m.method === 'initialize')).toBe(true));
    replyTo('initialize', { protocolVersion: 1 });
    await waitFor(() => expect(bridge.sent.some(m => m.method === 'session/new')).toBe(true));
    replyTo('session/new', { sessionId: 's-1', modes: {
      currentModeId: 'permission-profile:local', availableModes: [{ id: 'default', name: 'Manual' }],
    } });
    const key = serverGate ? 'notice.profileModeMovedServerGate' : 'notice.profileModeMoved';
    await waitFor(() => expect(screen.getByText(`${key}:{"mode":"permission-profile:local"}`)).toBeInTheDocument());
    expect(screen.queryByText(/notice\.modeMoved/)).toBeNull();
  });
});

describe('permission card: a person deciding is not a stalled turn', () => {
  /*
   * ⚠️ Caught by this very fix's first outing in the installed rc.12 build: a permission card sat on
   * screen while the notice under it said the agent had gone quiet for three minutes. Updates do
   * stop while an answer is awaited -- but the person is the thing that has stopped, the card
   * already explains the wait, and telling somebody nothing is happening while they are the thing
   * not happening is worse than saying nothing.
   */
  it('while an approval card is up it is not called stalled even when quiet', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await bootSession();
      fireEvent.change(screen.getByRole('textbox'), { target: { value: '지도 만들어줘' } });
      fireEvent.click(screen.getByTestId('acp-chat-send'));
      emit(permissionRequest('/tmp/vault/a.md', 91));
      await waitFor(() =>
        expect(screen.getByTestId("acp-permission-card")).toBeInTheDocument(),
      );

      await vi.advanceTimersByTimeAsync(TURN_SILENCE_LIMIT_MS + 6_000);
      expect(screen.queryByTestId('acp-chat-turn-silent')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
