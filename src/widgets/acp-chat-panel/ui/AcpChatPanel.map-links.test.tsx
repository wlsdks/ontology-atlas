/**
 * What a turn hands the map: names in an answer, touched nodes, tool targets, the presentation and
 * live activity.
 * The fake agent and boot helpers live in `tests/helpers/acp-chat-panel-harness.tsx`.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  bootSession,
  bridge,
  emit,
  replyTo,
  resetPanelHarness,
  waitFor,
} from '@/tests/helpers/acp-chat-panel-harness';
import { AcpChatPanel } from './AcpChatPanel';

afterEach(resetPanelHarness);

describe('node names in an answer: linked to the map', () => {
  /**
   * What the model (`link-slugs.ts`) picks out is pinned by its own test. What is
   * pinned here is **whether the marks really appear inside the answer, and whether
   * hovering sends that name out to the map**.
   */
  async function agentSays(text: string, extra: Record<string, unknown> = {}) {
    const hovered: (string | null)[] = [];
    render(
      <AcpChatPanel
        resumeLatest={false}
        runtimeId="claude-acp"
        runtimeLabel="Claude Agent"
        vaultRoot="/vault"
        mcpServers={[{ name: 'atlas-vault' }]}
        knownSlugs={new Set(['capabilities/invoice', 'domains/payment'])}
        onHoverSlug={(s) => hovered.push(s)}
        {...extra}
      />,
    );
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
    replyTo('initialize', { protocolVersion: 1 });
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/new')).toBe(true));
    replyTo('session/new', { sessionId: 's-1' });
    await waitFor(() =>
      expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'),
    );
    // In the real order — a person asks and the agent answers.
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '봐줘' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await waitFor(() => expect(screen.getByText('봐줘')).toBeInTheDocument());
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { update: { sessionUpdate: 'agent_message_chunk', content: { text } } },
    });
    // The live bubble reveals through requestAnimationFrame. Wait for the full
    // sentence before returning so a test never holds a slug span that the next
    // reveal frame replaces between lookup and pointer dispatch.
    await waitFor(() => expect(document.querySelector('[data-acp-entry="agent"]')).toHaveTextContent(text));
    return hovered;
  }

  it('a known name gets a mark, and hovering it sends that name out', async () => {
    const hovered = await agentSays('먼저 capabilities/invoice 를 봤어요.');

    const mark = await screen.findByTestId('acp-chat-slug');
    expect(mark.getAttribute('data-slug')).toBe('capabilities/invoice');

    fireEvent.pointerEnter(mark);
    expect(hovered.at(-1), 'hovered but nothing was sent to the map').toBe(
      'capabilities/invoice',
    );
    fireEvent.pointerLeave(mark);
    // It must be cleared on leave — otherwise the highlight stays on.
    expect(hovered.at(-1), 'the mouse left but the highlight did not turn off').toBeNull();
  });

  it('an unknown name gets no mark, so no link is made that goes nowhere when pressed', async () => {
    await agentSays('src/features/acp-session/model/x.ts 를 고쳤어요.');
    await waitFor(() => expect(document.querySelectorAll('[data-acp-entry="agent"]').length).toBe(1));
    expect(screen.queryAllByTestId('acp-chat-slug')).toHaveLength(0);
  });

  it('without the known names it marks nothing, and does not guess when it does not know the vault', async () => {
    await agentSays('먼저 capabilities/invoice 를 봤어요.', { knownSlugs: undefined });
    await waitFor(() => expect(document.querySelectorAll('[data-acp-entry="agent"]').length).toBe(1));
    expect(screen.queryAllByTestId('acp-chat-slug')).toHaveLength(0);
  });
});

describe('tool line: says which node was touched', () => {
  it('writes the node the tool touched, and hovering it goes out to the map', async () => {
    const hovered: (string | null)[] = [];
    render(
      <AcpChatPanel
        resumeLatest={false}
        runtimeId="claude-acp"
        runtimeLabel="Claude Agent"
        vaultRoot="/vault"
        mcpServers={[{ name: 'atlas-vault' }]}
        knownSlugs={new Set(['capabilities/invoice'])}
        onHoverSlug={(s) => hovered.push(s)}
      />,
    );
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
    replyTo('initialize', { protocolVersion: 1 });
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/new')).toBe(true));
    replyTo('session/new', { sessionId: 's-1' });
    await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'tc-1',
          title: 'mcp__atlas-vault__get_concept',
          kind: 'read',
          status: 'pending',
          rawInput: { slug: 'capabilities/invoice' },
        },
      },
    });

    const mark = await screen.findByTestId('acp-chat-slug');
    expect(mark.getAttribute('data-slug')).toBe('capabilities/invoice');
    fireEvent.pointerEnter(mark);
    expect(hovered.at(-1)).toBe('capabilities/invoice');
  });

  it('touching an unknown node writes nothing, so it never points at something that does not exist', async () => {
    render(
      <AcpChatPanel
        resumeLatest={false}
        runtimeId="claude-acp"
        runtimeLabel="Claude Agent"
        vaultRoot="/vault"
        mcpServers={[{ name: 'atlas-vault' }]}
        knownSlugs={new Set(['capabilities/invoice'])}
      />,
    );
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
    replyTo('initialize', { protocolVersion: 1 });
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/new')).toBe(true));
    replyTo('session/new', { sessionId: 's-1' });
    await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'tc-2',
          title: 'mcp__atlas-vault__get_concept',
          kind: 'read',
          status: 'pending',
          rawInput: { slug: 'capabilities/does-not-exist' },
        },
      },
    });
    await waitFor(() =>
      expect(document.querySelectorAll('[data-acp-entry="tool"]').length).toBe(1),
    );
    expect(screen.queryAllByTestId('acp-chat-slug')).toHaveLength(0);
  });
});

describe('tool call: moves the map to the exact target', () => {
  it('passes get_concept input once as a focus on a real node', async () => {
    const onMapIntent = vi.fn();
    await bootSession({
      knownSlugs: new Set(['capabilities/order']),
      onMapIntent,
    });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '주문 찾아줘' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));

    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'focus-1',
          title: 'mcp__atlas-vault__get_concept',
          kind: 'read',
          status: 'pending',
          rawInput: { slug: 'capabilities/order' },
        },
      },
    });

    await waitFor(() =>
      expect(onMapIntent).toHaveBeenCalledWith({
        kind: 'focus',
        slug: 'capabilities/order',
        toolCallId: 'focus-1',
      }),
    );
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call_update',
          toolCallId: 'focus-1',
          status: 'completed',
        },
      },
    });
    await waitFor(() => expect(onMapIntent).toHaveBeenCalledTimes(1));
  });

  it('passes the two endpoints of find_path as a path intent and does not interpret the answer sentence', async () => {
    const onMapIntent = vi.fn();
    await bootSession({
      knownSlugs: new Set(['capabilities/cart', 'capabilities/order']),
      onMapIntent,
    });
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: '장바구니와 주문 연결 보여줘' },
    });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { text: 'capabilities/cart → capabilities/order 경로입니다.' },
        },
      },
    });
    expect(onMapIntent).not.toHaveBeenCalled();

    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'path-1',
          title: 'mcp__atlas-vault__find_path',
          kind: 'read',
          status: 'pending',
          rawInput: { from: 'capabilities/cart', to: 'capabilities/order' },
        },
      },
    });

    await waitFor(() =>
      expect(onMapIntent).toHaveBeenCalledWith({
        kind: 'path',
        from: 'capabilities/cart',
        to: 'capabilities/order',
        toolCallId: 'path-1',
      }),
    );
  });
});

describe('Ontology DNA presentation: sees the same ACP turn as scenes', () => {
  it('opens inside the analysis without a map callback, and moving the map stays a separate choice', async () => {
    const onDraftPresenceChange = vi.fn();
    const onPresentationOpenMap = vi.fn();
    const slugs = ['ontology-atlas', 'domains/agent-integration', 'capabilities/mcp-server'];
    await bootSession({
      contextLabel: '분석 · 흐름',
      knownSlugs: new Set(slugs),
      knownRelations: new Set(),
      presentationIntent: 'business-flow',
      presentationRequest: '분석 안에서 설명해줘',
      onDraftPresenceChange,
      onPresentationOpenMap,
    });
    expect(screen.getByTestId('acp-chat-context')).toHaveTextContent('분석 · 흐름');
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: '분석 안에서 설명해줘' },
    });
    await waitFor(() => expect(onDraftPresenceChange).toHaveBeenLastCalledWith(true));
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await waitFor(() => expect(onDraftPresenceChange).toHaveBeenLastCalledWith(false));

    act(() => {
      slugs.forEach((slug, index) => emit({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          update: {
            sessionUpdate: 'tool_call',
            toolCallId: `analysis-read-${index + 1}`,
            title: 'mcp__atlas-vault__get_concept',
            kind: 'read',
            status: 'completed',
            rawInput: { slug, body: 'full' },
          },
        },
      }));
      emit({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: {
              text: [
                '### 제품',
                'ontology-atlas 설명.',
                '',
                '### 책임',
                'domains/agent-integration 설명.',
                '',
                '### 구현',
                'capabilities/mcp-server 설명.',
              ].join('\n'),
            },
          },
        },
      });
    });
    act(() => replyTo('session/prompt', { stopReason: 'end_turn' }));

    fireEvent.click(await screen.findByTestId('acp-presentation-open'));
    const presentation = await screen.findByTestId('acp-presentation');
    expect(within(presentation).getByTestId('acp-presentation-citation').tagName).toBe('SPAN');
    fireEvent.click(within(presentation).getByTestId('acp-presentation-open-map'));
    expect(onPresentationOpenMap).toHaveBeenCalledWith('ontology-atlas', 'analysis-read-1');
  });

  it('opens the presentation only for an answer after source-hidden full reads finish, and focuses the same node in every scene', async () => {
    const onMapIntent = vi.fn();
    const onPresentationVisibilityChange = vi.fn();
    const slugs = [
      'ontology-atlas',
      'domains/agent-integration',
      'capabilities/mcp-server',
    ];
    await bootSession({
      knownSlugs: new Set(slugs),
      knownRelations: new Set(),
      presentationIntent: 'business-flow',
      presentationRequest: 'DNA를 설명해줘',
      onPresentationVisibilityChange,
      onMapIntent,
    });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'DNA를 설명해줘' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));

    act(() => {
      slugs.forEach((slug, index) => {
        emit({
          jsonrpc: '2.0',
          method: 'session/update',
          params: {
            update: {
              sessionUpdate: 'tool_call',
              toolCallId: `read-${index + 1}`,
              title: 'mcp__atlas-vault__get_concept',
              kind: 'read',
              status: 'completed',
              rawInput: { slug, body: 'full' },
            },
          },
        });
      });
      emit({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: {
              text: [
                '### 왜 존재하나요?',
                'ontology-atlas 는 제품 의미를 설명합니다.',
                '',
                '### 누가 책임지나요?',
                'domains/agent-integration 이 연결 경계를 책임집니다.',
                '',
                '### 어떻게 구현되나요?',
                'capabilities/mcp-server 가 구현하며 완전성은 unknown 입니다.',
              ].join('\n'),
            },
          },
        },
      });
    });
    act(() => replyTo('session/prompt', { stopReason: 'end_turn' }));

    const open = await screen.findByTestId('acp-presentation-open');
    fireEvent.click(open);
    const presentation = screen.getByTestId('acp-presentation');
    expect(presentation).toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toBe(presentation));
    expect(onPresentationVisibilityChange).toHaveBeenLastCalledWith(true);
    expect(screen.getByTestId('acp-chat-transcript')).toHaveAttribute('inert');
    expect(within(presentation).getByText('왜 존재하나요?')).toBeInTheDocument();
    expect(onMapIntent).toHaveBeenLastCalledWith({
      kind: 'focus',
      slug: 'ontology-atlas',
      toolCallId: 'read-1',
    });

    fireEvent.keyDown(presentation, { key: 'ArrowRight' });
    expect(within(presentation).getByText('누가 책임지나요?')).toBeInTheDocument();
    expect(onMapIntent).toHaveBeenLastCalledWith({
      kind: 'focus',
      slug: 'domains/agent-integration',
      toolCallId: 'read-2',
    });

    fireEvent.click(within(presentation).getByRole('button', { name: 'backToChat' }));
    await waitFor(() => expect(screen.queryByTestId('acp-presentation')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(open));
    expect(onPresentationVisibilityChange).toHaveBeenLastCalledWith(false);

    fireEvent.click(open);
    const reopened = await screen.findByTestId('acp-presentation');
    fireEvent.keyDown(reopened, { key: 'ArrowRight' });
    fireEvent.click(screen.getByTestId('acp-presentation-ask'));
    await waitFor(() => expect(screen.queryByTestId('acp-presentation')).toBeNull());
    const composer = screen.getByRole('textbox');
    expect(composer).toHaveValue(
      'presentation.askPrompt:{"title":"누가 책임지나요?"}',
    );
    await waitFor(() => expect(document.activeElement).toBe(composer));
    expect(onPresentationVisibilityChange).toHaveBeenLastCalledWith(false);

    fireEvent.click(screen.getByTestId('acp-chat-send'));
    act(() => {
      emit({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { text: '해당 장면을 같은 근거로 더 설명했습니다.' },
          },
        },
      });
    });
    act(() => replyTo('session/prompt', { stopReason: 'end_turn' }));
    await waitFor(() =>
      expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'),
    );
    await waitFor(() => expect(screen.queryByTestId('acp-presentation-open')).toBeNull());
    expect(screen.queryByTestId('acp-presentation-blocked')).toBeNull();
  });

  it('a turn mixed with non-Atlas tools is blocked with a named status explanation and the presentation door stays closed', async () => {
    await bootSession({
      knownSlugs: new Set(['ontology-atlas']),
      knownRelations: new Set(),
      presentationIntent: 'business-flow',
      presentationRequest: '정확한 Flow 요청',
      onMapIntent: vi.fn(),
    });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '정확한 Flow 요청' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));

    act(() => {
      emit({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          update: {
            sessionUpdate: 'tool_call',
            toolCallId: 'source-read',
            title: 'Read src/secret.ts',
            kind: 'read',
            status: 'completed',
            rawInput: { file_path: 'src/secret.ts' },
          },
        },
      });
      emit({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          update: {
            sessionUpdate: 'tool_call',
            toolCallId: 'atlas-read',
            title: 'mcp__atlas-vault__get_concept',
            kind: 'read',
            status: 'completed',
            rawInput: { slug: 'ontology-atlas', body: 'full' },
          },
        },
      });
      emit({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: {
              text: [
                '### 1',
                'ontology-atlas 설명.',
                '',
                '### 2',
                'ontology-atlas 설명.',
                '',
                '### 3',
                'ontology-atlas 설명.',
              ].join('\n'),
            },
          },
        },
      });
    });
    act(() => replyTo('session/prompt', { stopReason: 'end_turn' }));

    const blocked = await screen.findByTestId('acp-presentation-blocked');
    expect(blocked).toHaveAttribute('role', 'status');
    expect(blocked).toHaveTextContent('presentation.blockReason.source_hidden_unproven');
    expect(screen.queryByTestId('acp-presentation-open')).toBeNull();
  });
});

/** Activity is reported only while a turn runs; reporting it when idle would state a falsehood. */
describe('chat panel: announces only while a turn is running', () => {
  it('passes structured input only while the tool is actually called and clears it afterward', async () => {
    const seen: Array<{ id: string; toolKind: string | null; rawInput: unknown } | null> = [];
    await bootSession({ onTurnToolActivityChange: (activity) => seen.push(activity) });

    fireEvent.change(screen.getByRole('textbox'), { target: { value: '읽어 줘' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'read-1',
          title: 'Read plan',
          kind: 'read',
          status: 'pending',
          rawInput: { path: 'sources/plan.md' },
        },
      },
    });
    await waitFor(() =>
      expect(seen.at(-1)).toMatchObject({
        id: 'read-1',
        toolKind: 'read',
        rawInput: { path: 'sources/plan.md' },
      }),
    );

    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { update: { sessionUpdate: 'tool_call_update', toolCallId: 'read-1', status: 'completed' } },
    });
    await waitFor(() => expect(seen.at(-1)).toBeNull());
  });

  it('a finished tool row is handed to observation once and at once, regardless of a later turn cancellation', async () => {
    const observed: Array<{ id: string; status: string; toolKind: string }> = [];
    await bootSession({ onTerminalToolObservation: (event) => observed.push(event) });

    fireEvent.change(screen.getByRole('textbox'), { target: { value: '읽어 줘' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'read-now',
          title: 'Read now',
          kind: 'read',
          status: 'pending',
          rawInput: { path: 'sources/plan.md' },
        },
      },
    });
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { update: { sessionUpdate: 'tool_call_update', toolCallId: 'read-now', status: 'completed' } },
    });
    await waitFor(() => expect(observed).toEqual([
      expect.objectContaining({ id: 'read-now', status: 'completed', toolKind: 'read' }),
    ]));

    // Adapters can repeat a terminal update. It is one observed tool, not two receipts.
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { update: { sessionUpdate: 'tool_call_update', toolCallId: 'read-now', status: 'cancelled' } },
    });
    await waitFor(() => expect(observed).toHaveLength(1));
  });

  it('drains the last completed read when its update and turn end share a React batch', async () => {
    const observed: Array<{ id: string; status: string }> = [];
    await bootSession({ onTerminalToolObservation: (event) => observed.push(event) });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Read once' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await act(async () => {
      emit({ jsonrpc: '2.0', method: 'session/update', params: { update: {
        sessionUpdate: 'tool_call', toolCallId: 'last-read', title: 'Read', kind: 'read',
        status: 'completed', rawInput: { path: 'sources/plan.md' },
      } } });
      replyTo('session/prompt', { stopReason: 'end_turn' });
    });
    expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready');
    expect(observed).toEqual([expect.objectContaining({ id: 'last-read', status: 'completed' })]);
  });

  it('turns on when sent and off when the answer ends', async () => {
    const seen: Array<{ state: string; summary: string | null } | null> = [];
    render(
      <AcpChatPanel
        resumeLatest={false}
        runtimeId="claude-acp"
        runtimeLabel="Claude Code"
        vaultRoot="/vault"
        mcpServers={[{ name: 'atlas-vault' }]}
        onTurnActivityChange={(activity) => seen.push(activity)}
      />,
    );
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
    replyTo('initialize', { protocolVersion: 1 });
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/new')).toBe(true));
    replyTo('session/new', { sessionId: 's-1' });
    await waitFor(() =>
      expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'),
    );

    // Nothing has been asked yet — it must never have lit.
    expect(seen.some(Boolean), 'says it is active though only the session was opened').toBe(false);

    fireEvent.change(screen.getAllByRole('textbox')[0], { target: { value: '안녕' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await waitFor(() => expect(seen.at(-1)).toMatchObject({ state: 'planning', summary: '안녕' }));

    const call = [...bridge.sent].reverse().find((m) => m.method === 'session/prompt');
    emit({ jsonrpc: '2.0', id: call?.id, result: { stopReason: 'end_turn' } });
    await waitFor(() => expect(seen.at(-1)).toBeNull());
  });

  it('turns it off when the panel disappears, rather than leaving it on', async () => {
    const seen: Array<{ state: string } | null> = [];
    const toolSeen: Array<{ id: string } | null> = [];
    const view = render(
      <AcpChatPanel
        resumeLatest={false}
        runtimeId="claude-acp"
        runtimeLabel="Claude Code"
        vaultRoot="/vault"
        mcpServers={[{ name: 'atlas-vault' }]}
        onTurnActivityChange={(activity) => seen.push(activity)}
        onTurnToolActivityChange={(activity) => toolSeen.push(activity)}
      />,
    );
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
    view.unmount();
    expect(seen.at(-1)).toBeNull();
    expect(toolSeen.at(-1)).toBeNull();
  });
});
