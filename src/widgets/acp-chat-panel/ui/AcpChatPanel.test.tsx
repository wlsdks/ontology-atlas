/**
 * What the transcript draws: streamed answers, requests, thinking, markdown and turn boundaries.
 * The fake agent and boot helpers live in `tests/helpers/acp-chat-panel-harness.tsx`.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  bootSession,
  bridge,
  emit,
  permissionRequest,
  replyTo,
  resetPanelHarness,
  startUserTurn,
  waitFor,
} from '@/tests/helpers/acp-chat-panel-harness';
import type { TaskBaselineCaptureResult } from '@/features/acp-session';
import { AcpChatPanel } from './AcpChatPanel';

afterEach(resetPanelHarness);

describe('chat panel: draws only what happened', () => {
  it('renders an empty panel and a streamed turn', async () => {
    await bootSession();
    await startUserTurn('A request');
    act(() => {
      emit({ jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'tool_call', toolCallId: 'read-1', title: 'Read node', kind: 'read', status: 'completed' } } });
      emit({ jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'An answer.' } } } });
    });
    expect(await screen.findByText('An answer.')).toBeInTheDocument();
    act(() => replyTo('session/prompt', { stopReason: 'end_turn' }));
    await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
  });

  it('forwards and awaits task baseline capture before prompting the agent', async () => {
    let release!: (value: TaskBaselineCaptureResult) => void;
    const captureTaskBaseline = vi.fn(() => new Promise<TaskBaselineCaptureResult>((resolve) => { release = resolve; }));
    await bootSession({ captureTaskBaseline });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Review this task' } });
    fireEvent.click(screen.getByRole('button', { name: 'send' }));
    await waitFor(() => expect(captureTaskBaseline).toHaveBeenCalledTimes(1));
    expect(bridge.sent.some((message) => message.method === 'session/prompt')).toBe(false);
    release({ status: 'unavailable', capturedAt: 'now', vaultId: '/vault', scope: { requestedSlugs: [], capturedSlugs: [] }, counts: { requested: 0, captured: 0, bytes: 0 }, sourceUnavailableReasons: [], reasons: ['empty_scope'], documents: [], meaningBasis: null, sourceBasis: null });
    await waitFor(() => expect(bridge.sent.some((message) => message.method === 'session/prompt')).toBe(true));
  });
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

  it('the model and work mode do not become a fixed width that collides with the empty box or the stop button', async () => {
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
      models: {
        currentModelId: null,
        availableModels: [{ modelId: 'gpt-5.6-sol-low', name: 'GPT-5.6-Sol (low)' }],
      },
      modes: {
        currentModeId: null,
        availableModes: [{ id: 'default', name: 'Default' }],
      },
    });
    await waitFor(() =>
      expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'),
    );

    const choices = screen.getByTestId('acp-chat-choices');
    /*
     * Not `flex-1`: a `basis-0 flex-1` slot is served last, so the runtime name takes its full width
     * and clips the mode's word. Content-sized serves the control first; `min-w-0` lets it yield to send.
     */
    expect(choices).toHaveClass('flex', 'min-w-0');
    expect(choices).not.toHaveClass('flex-1');
    expect(choices).not.toHaveClass('shrink-0');
    // `className` lands on the Select's own wrapper; the trigger inside it is `w-full`.
    // A quiet picker is content-sized with a floor, never an equal slot that could swell.
    const modeWrapper = screen.getByTestId('acp-chat-mode').closest('.relative')!;
    expect(modeWrapper.className).toContain('min-w-[3rem]');
    expect(modeWrapper.className).toContain('shrink');
    expect(modeWrapper.className).toContain('max-w-[16rem]');
    /*
     * The name is the elastic one, and below the width that holds both it leaves. The class
     * carries both halves of that rule; which width it lands at is measured in the rendered
     * sweep, not here — jsdom has no layout.
     */
    const runtimeName = screen.getByTestId('acp-chat-runtime-label');
    expect(runtimeName.className).toContain('shrink-[9999]');
    expect(runtimeName.className).toContain('@min-[286px]/composer:inline');
    expect(screen.queryByTestId('acp-chat-runtime')).toBeNull();
    expect(screen.getByTestId('acp-chat-runtime-label')).toHaveTextContent('Claude Code · GPT-5.6-Sol (low)');
    expect(screen.getByTestId('acp-chat-mode')).toHaveTextContent('mode');

    fireEvent.change(screen.getByRole('textbox'), { target: { value: '계속해 줘' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await waitFor(() => expect(screen.getByTestId('acp-chat-stop')).toBeInTheDocument());
    expect(screen.getByTestId('acp-chat-choices')).toBeInTheDocument();
  });

  it('lists only the tool\'s own modes in the picker, and shows none when the tool offers none', async () => {
    await bootSession({}, { currentModeId: 'default', availableModes: [{ id: 'default', name: 'Default' }, { id: 'plan', name: 'Plan' }] });
    fireEvent.click(screen.getByTestId('acp-chat-mode'));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      expect.stringContaining('modeName.default'),
      expect.stringContaining('modeName.plan'),
    ]);
    cleanup();
    bridge.sent = [];

    await bootSession();
    expect(screen.queryByTestId('acp-chat-mode')).toBeNull();
  });

  /** The whole request stays one disclosure away; the transcript opens on the readable sentence only. */
  it('a request the app built stands as only a readable sentence, and the full text stays once expanded', async () => {
    await bootSession();
    const composed = [
      '이 온톨로지의 뜻과 경계를 검토해 줘.',
      'Scope: {"projectSlug":"storefront"}.',
      'Keep the answer useful as plain Markdown.',
    ].join('\n');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: composed } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));

    const bubble = await waitFor(() => document.querySelector('[data-acp-entry="user"]')!);
    expect(bubble).toHaveAttribute('data-user-request', 'app-composed');
    expect(bubble).toHaveTextContent('이 온톨로지의 뜻과 경계를 검토해 줘.');
    expect(bubble).not.toHaveTextContent('Scope: {"projectSlug"');
    // Verbatim and in one piece behind the disclosure, which stands outside the quotation.
    const fold = screen.getByTestId('acp-chat-request-full');
    expect(bubble.contains(fold)).toBe(false);
    fireEvent.click(fold);
    expect(document.getElementById(fold.getAttribute('aria-controls')!)).toHaveTextContent('Scope: {"projectSlug":"storefront"}.');
  });

  it('line breaks a person typed stay line breaks in the bubble', async () => {
    await bootSession();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '첫째 줄\n둘째 줄' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    const bubble = await waitFor(() => document.querySelector('[data-acp-entry="user"]')!);
    expect(bubble).toHaveAttribute('data-user-request', 'typed');
    expect(screen.queryByTestId('acp-chat-request-full')).toBeNull();
    expect(bubble.className).toContain('whitespace-pre-wrap');
  });

  it('once the session stands it becomes ready, and what was sent and received each stay', async () => {
    await bootSession();

    fireEvent.change(screen.getByRole('textbox'), { target: { value: '이 폴더 정리해줘' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await waitFor(() => expect(screen.getByText('이 폴더 정리해줘')).toBeInTheDocument());

    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { update: { sessionUpdate: 'agent_message_chunk', content: { text: '네, ' } } },
    });
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { update: { sessionUpdate: 'agent_message_chunk', content: { text: '볼게요.' } } },
    });

    // Several chunks still make one bubble — a single sentence arrives split up.
    await waitFor(() => expect(screen.getByText('네, 볼게요.')).toBeInTheDocument());
    expect(screen.getAllByText(/네, 볼게요\./)).toHaveLength(1);
  });

  /*
   * The answer column is 260px at the dock floor, so a long command sits behind `overflow-x`
   * and needs a copy control.
   */
  it('a command in an answer can be taken whole, even if it looks cut off', async () => {
    const written: string[] = [];
    Object.defineProperty(window.navigator, 'clipboard', {
      configurable: true,
      value: { writeText: (text: string) => { written.push(text); return Promise.resolve(); } },
    });
    await bootSession();
    const command = 'pnpm atlas compile --page wiki/architecture.md --force --locale ko';
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: { sessionUpdate: 'agent_message_chunk', content: { text: `Run it:\n\n\`\`\`bash\n${command}\n\`\`\`` } },
      },
    });

    const chip = await screen.findByTestId('acp-chat-code-copy');
    fireEvent.click(chip);
    // What is copied is the command as drawn, not the markdown fence around it.
    await waitFor(() => expect(written).toEqual([`${command}\n`]));
    await waitFor(() => expect(chip.textContent).toBe('codeCopied'));
  });

  it('a table gets no copy chip, because it is for reading and not a command', async () => {
    await bootSession();
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: { sessionUpdate: 'agent_message_chunk', content: { text: '| 항목 | 값 |\n| --- | --- |\n| 소스 | 없음 |' } },
      },
    });
    await screen.findByTestId('acp-chat-markdown-table');
    expect(screen.queryByTestId('acp-chat-code-copy')).toBeNull();
  });

  it('draws the GFM table from the agent as a table with cell borders and horizontal scroll even in a narrow panel', async () => {
    await bootSession();
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { text: '| 항목 | 값 |\n| --- | --- |\n| 소스 코드 | 연결 안 됨 |' },
        },
      },
    });

    const scroller = await screen.findByTestId('acp-chat-markdown-table');
    expect(scroller).toHaveClass('overflow-x-auto');
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: '항목' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '연결 안 됨' })).toBeInTheDocument();
  });

  it('draws thinking and speech as different things, so the intermediate process is not read as the conclusion', async () => {
    await bootSession();
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { update: { sessionUpdate: 'agent_thought_chunk', content: { text: '**어디부터** 볼까' } } },
    });
    const opener = await screen.findByTestId('acp-chat-turn-thoughts');
    expect(document.querySelector('[data-acp-entry="thought"]')).toBeNull();
    expect(document.querySelector('[data-acp-entry="agent"]')).toBeNull();

    fireEvent.click(opener);
    const dialog = await screen.findByTestId('acp-chat-thoughts-dialog');
    expect(dialog.querySelector('[data-acp-entry="thought"]')).not.toBeNull();
    expect(screen.queryByText('**어디부터** 볼까')).toBeNull();
    expect(screen.getByText('어디부터').tagName).toBe('STRONG');
  });

  it('a call waiting on the person stays still and says so, while a running one sweeps', async () => {
    bridge.verdict = 'allow-inside-vault';
    await bootSession();
    await startUserTurn('go');
    for (const [toolCallId, title, kind] of [
      ['tc-run', 'mcp__atlas-vault__list_concepts', 'read'],
      ['tc1', 'Write /vault/notes.md', 'edit'],
    ]) {
      emit({
        jsonrpc: '2.0',
        method: 'session/update',
        params: { update: { sessionUpdate: 'tool_call', toolCallId, title, kind, status: 'pending' } },
      });
    }
    emit(permissionRequest('/vault/notes.md', 77, 'edit'));
    await waitFor(() => expect(screen.getByTestId('acp-permission-card')).toBeInTheDocument());

    const rows = [...document.querySelectorAll<HTMLElement>('[data-acp-entry="tool"]')];
    const waiting = rows.find((row) => row.getAttribute('data-tool-phase') === 'awaiting');
    const running = rows.find((row) => row.getAttribute('data-tool-phase') === 'running');
    expect(waiting).toBeDefined();
    expect(running).toBeDefined();
    expect(waiting!.querySelectorAll('.acp-working-shimmer')).toHaveLength(0);
    expect(waiting!.querySelector('[data-testid="acp-chat-tool-outcome"]')).toHaveTextContent('status.awaiting');
    expect(running!.querySelector('[data-tool-label-text]')).toHaveClass('acp-working-shimmer');
    // The composer agrees: waiting on the person, not working.
    expect(screen.getByTestId('acp-status-words')).not.toHaveClass('acp-working-shimmer');
  });

  it('shows what the agent is thinking as one line while it thinks, and gathers it once the turn ends', async () => {
    await bootSession();
    await startUserTurn('go');
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { update: { sessionUpdate: 'agent_thought_chunk', content: { text: '**Planning the map**\n\nfirst the domains' } } },
    });
    const live = await screen.findByTestId('acp-chat-live-thought');
    expect(live).toHaveTextContent('Planning the map');
    expect(live.querySelector('.acp-working-shimmer')).not.toBeNull();

    act(() => replyTo('session/prompt', { stopReason: 'end_turn' }));
    await waitFor(() => expect(screen.queryByTestId('acp-chat-live-thought')).toBeNull());
    expect(screen.getByTestId('acp-chat-turn-thoughts')).toBeInTheDocument();
  });

});

describe('chat panel: a screen a person reads', () => {
  it('draws the answer from the agent as markdown, so backticks do not stay as characters', async () => {
    /*
     * On the real thing it came out like this: ``This folder (`my-ontology-2`) is …`` —
     * backticks and all. This repository already has a renderer and only this screen
     * was not using it.
     */
    await bootSession();
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { text: '이 폴더의 `payment` 노드를 봤어요.\n\n- 하나\n- 둘' },
        },
      },
    });

    const body = await waitFor(() => {
      const domElement = document.querySelector('[data-acp-entry="agent"]');
      expect(domElement).not.toBeNull();
      return domElement!;
    });
    // The backticks disappear and it becomes a code fragment.
    expect(body.querySelector('code')?.textContent).toBe('payment');
    expect(body.textContent).not.toContain('`');
    // A list is drawn as a list too.
    expect(body.querySelectorAll('li')).toHaveLength(2);
  });

  it('a tool line writes what happened, not the function name', async () => {
    await bootSession();
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'tc-known',
          title: 'mcp__atlas-vault__add_concept',
          kind: 'other',
          status: 'pending',
        },
      },
    });
    const row = await waitFor(() => {
      const domElement = document.querySelector('[data-acp-entry="tool"]');
      expect(domElement).not.toBeNull();
      return domElement!;
    });
    expect(row).toHaveAttribute('data-tool-label', 'known');
    // A function name still on screen means it was not fixed.
    expect(row.textContent).not.toContain('mcp__');
    expect(row.textContent).not.toContain('add_concept');
  });

  it('an unknown tool shows only its name, with no plausible-sounding wording invented', async () => {
    await bootSession();
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'tc-raw',
          title: 'Terminal',
          kind: 'execute',
          status: 'pending',
        },
      },
    });
    const row = await waitFor(() => {
      const domElement = document.querySelector('[data-acp-entry="tool"]');
      expect(domElement).not.toBeNull();
      return domElement!;
    });
    expect(row).toHaveAttribute('data-tool-label', 'raw');
    expect(row.textContent).toContain('Terminal');
  });
});

describe('chat panel: my question and the answer are separated', () => {
  it('a turn boundary is drawn from the second question on', async () => {
    await bootSession();
    const box = screen.getByRole('textbox');

    fireEvent.change(box, { target: { value: '첫 질문' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await waitFor(() => expect(screen.getByText('첫 질문')).toBeInTheDocument());
    // A boundary drawn with nothing above it is not a boundary but decoration.
    expect(document.querySelectorAll('[data-turn-start]')).toHaveLength(0);

    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { update: { sessionUpdate: 'agent_message_chunk', content: { text: '답' } } },
    });
    // The next message can only be sent once the turn ends — the composer locks while it runs.
    replyTo('session/prompt', { stopReason: 'end_turn' });
    await waitFor(() =>
      expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'),
    );

    fireEvent.change(box, { target: { value: '둘째 질문' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));

    await waitFor(() =>
      expect(document.querySelectorAll('[data-turn-start]'), 'the turn changed but there is no boundary').toHaveLength(1),
    );
  });
});
