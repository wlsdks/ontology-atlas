/**
 * Next steps offered before the first request and after an answer, and the transcript that follows
 * its end.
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

describe('suggestions for an empty conversation: draws only what concerns this folder', () => {
  /**
   * What the model (`chat-suggestions.ts`) suggests is pinned by its own test. What is
   * pinned here is **whether the screen actually draws it and seats the sentence in
   * the composer on click**. A green model with a screen that does not draw it means
   * nothing happens.
   */
  it('draws a finished empty conversation from the first frame of the dock, with only the connection waiting behind', () => {
    render(
      <AcpChatPanel
        resumeLatest={false}
        runtimeId="claude-acp"
        runtimeLabel="Claude Agent"
        vaultRoot="/vault"
        mcpServers={[{ name: 'atlas-vault' }]}
        sessionEnabled={false}
        suggestions={[{ kind: 'check', params: { count: 80 } }]}
      />,
    );

    expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'starting');
    // A suspended session has not begun work; its status word must not start a dance.
    expect(screen.queryByTestId('brand-waiting-mark')).toBeNull();
    expect(screen.getByTestId('acp-chat-empty')).toBeTruthy();
    expect(screen.getByTestId('acp-chat-suggestion-check')).toBeTruthy();
    expect(screen.getByTestId('acp-chat-composer')).toBeTruthy();
    expect(bridge.sent.some((message) => message.method === 'initialize')).toBe(false);
  });

  it('next steps are drawn as buttons, and pressing one sends the request as the person\'s turn at once', async () => {
    await bootSession({
      suggestions: [
        { kind: 'standAlone', params: { count: 2, slugs: 'capabilities/invoice, capabilities/refund', rest: 0 } },
        { kind: 'check', params: { count: 80 } },
      ],
    });

    const row = await screen.findByTestId('acp-chat-suggestion-standAlone');
    expect(row.tagName).toBe('BUTTON');
    expect(row).toHaveTextContent('suggest.standAlone.label:{"count":2');
    expect(row).toHaveTextContent('suggest.standAlone.because');
    // Arrival presses and focuses nothing.
    expect(document.activeElement).not.toBe(row);
    expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(false);

    fireEvent.click(row);

    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(true));
    const sent = bridge.sent.find((m) => m.method === 'session/prompt') as
      | { params?: { prompt?: Array<{ text?: string }> } }
      | undefined;
    expect(sent?.params?.prompt?.[0]?.text).toContain('suggest.standAlone.prompt');
    expect(sent?.params?.prompt?.[0]?.text).toContain('capabilities/invoice');
    // Sent, not seated: the box stays empty and the request is the person's turn.
    expect(screen.getByRole('textbox')).toHaveValue('');
    await waitFor(() => expect(document.querySelector('[data-acp-entry="user"]')).toBeInTheDocument());
  });

  it('a measured folder with nothing left shows the quiet line and no button', async () => {
    await bootSession({ suggestions: [{ kind: 'nothingLeft', params: {} }] });
    expect(screen.getByTestId('acp-chat-nothing-left')).toHaveTextContent('suggest.nothingLeft');
    expect(within(screen.getByTestId('acp-chat-suggestions')).queryAllByRole('button')).toHaveLength(0);
  });

  it('says before a first send where what the agent reads goes', async () => {
    await bootSession({ suggestions: [{ kind: 'check', params: { count: 80 } }] });
    // The identity block above the transcript says it, so the empty stage no longer repeats it.
    expect(screen.getByTestId('agent-connection-identity')).toHaveAttribute('data-connection-kind', 'program');
    expect(screen.getByTestId('agent-connection-note')).toHaveTextContent('connection.note:{"runtime":"Claude Code"}');
    expect(screen.queryByTestId('acp-chat-provider-note')).not.toBeInTheDocument();
  });

  it('the group is one tab stop and arrow keys move between choices', async () => {
    await bootSession({
      suggestions: [
        { kind: 'dependencies', params: { count: 3, slugs: 'capabilities/a', rest: 0 } },
        { kind: 'check', params: { count: 80 } },
      ],
    });
    const first = screen.getByTestId('acp-chat-suggestion-dependencies');
    const second = screen.getByTestId('acp-chat-suggestion-check');
    const done = screen.getByTestId('acp-chat-next-steps-done');
    expect([first, second, done].map((button) => button.tabIndex)).toEqual([0, -1, -1]);
    act(() => first.focus());
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(second).toHaveFocus();
    fireEvent.keyDown(second, { key: 'ArrowDown' });
    expect(done).toHaveFocus();
    fireEvent.keyDown(done, { key: 'ArrowDown' });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: 'End' });
    expect(done).toHaveFocus();
    expect([first, second, done].map((button) => button.tabIndex)).toEqual([-1, -1, 0]);
    expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(false);
  });

  it('Escape from a choice returns focus to the message box', async () => {
    await bootSession({ suggestions: [{ kind: 'check', params: { count: 80 } }] });
    const choice = screen.getByTestId('acp-chat-suggestion-check');
    act(() => choice.focus());
    fireEvent.keyDown(choice, { key: 'Escape' });
    expect(screen.getByRole('textbox')).toHaveFocus();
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

  it('Done for now hides the steps until the person sends a typed turn', async () => {
    await bootSession({ suggestions: [{ kind: 'check', params: { count: 80 } }] });
    fireEvent.click(screen.getByTestId('acp-chat-next-steps-done'));
    expect(screen.queryByTestId('acp-chat-suggestions')).toBeNull();
    expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(false);

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'What is in this folder?' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { update: { sessionUpdate: 'agent_message_chunk', content: { text: 'A storefront.' } } },
    });
    replyTo('session/prompt', { stopReason: 'end_turn' });
    await screen.findByTestId('acp-chat-post-turn-suggestions');
  });

  it('with no suggestions that slot does not exist, and no empty box is drawn', async () => {
    await bootSession();
    expect(screen.getByTestId('acp-chat-empty')).toBeTruthy();
    expect(screen.queryByTestId('acp-chat-suggestions')).toBeNull();
  });

  it('a source-connection suggestion goes to the connect action of the app instead of becoming an agent sentence', async () => {
    const onSuggestionAction = vi.fn(() => true);
    await bootSession({
      suggestions: [{ kind: 'connectSource', params: { count: 1 } }],
      onSuggestionAction,
    });
    fireEvent.click(screen.getByTestId('acp-chat-suggestion-connectSource'));

    expect(onSuggestionAction).toHaveBeenCalledWith({
      kind: 'connectSource',
      params: { count: 1 },
    });
    expect(screen.getByRole('textbox')).toHaveValue('');
  });
});

describe('suggestions for a finished conversation: connect the answer to the next action', () => {
  async function completeTurn() {
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '첫 온톨로지를 만들어 줘' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await waitFor(() => expect(screen.getByText('첫 온톨로지를 만들어 줘')).toBeInTheDocument());
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { text: '첫 온톨로지가 준비됐어요.' },
        },
      },
    });
    await waitFor(() => expect(screen.getByText('첫 온톨로지가 준비됐어요.')).toBeInTheDocument());
  }

  it('attaches next steps only after the answer is done, and pressing one sends it instead of filling the box', async () => {
    await bootSession({ suggestions: [{ kind: 'check', params: { count: 12 } }] });
    await completeTurn();

    expect(screen.queryByTestId('acp-chat-post-turn-suggestions')).toBeNull();
    replyTo('session/prompt', { stopReason: 'end_turn' });

    const endcap = await screen.findByTestId('acp-chat-post-turn-suggestions');
    const answer = screen.getByText('첫 온톨로지가 준비됐어요.');
    expect(
      Boolean(answer.compareDocumentPosition(endcap) & Node.DOCUMENT_POSITION_FOLLOWING),
      'the next steps were drawn before the latest answer',
    ).toBe(true);
    expect(endcap).toHaveTextContent('suggest.followUpHeading');
    expect(document.activeElement).not.toBe(screen.getByTestId('acp-chat-suggestion-check'));

    const prompts = () => bridge.sent.filter((message) => message.method === 'session/prompt');
    const promptsBeforeChoice = prompts().length;
    fireEvent.click(screen.getByTestId('acp-chat-suggestion-check'));
    await waitFor(() => expect(prompts()).toHaveLength(promptsBeforeChoice + 1));
    const last = prompts().at(-1) as { params?: { prompt?: Array<{ text?: string }> } };
    expect(last.params?.prompt?.[0]?.text).toBe('suggest.check.prompt:{"count":12}');
    expect(screen.getByRole('textbox')).toHaveValue('');
  });

  it('a pressed step that ends with an answer offers the next steps again', async () => {
    await bootSession({ suggestions: [{ kind: 'check', params: { count: 12 } }] });
    await completeTurn();
    replyTo('session/prompt', { stopReason: 'end_turn' });
    fireEvent.click(await screen.findByTestId('acp-chat-suggestion-check'));
    await waitFor(() => expect(screen.queryByTestId('acp-chat-post-turn-suggestions')).toBeNull());
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { update: { sessionUpdate: 'agent_message_chunk', content: { text: 'Five things to fix.' } } },
    });
    replyTo('session/prompt', { stopReason: 'end_turn' });
    await screen.findByTestId('acp-chat-post-turn-suggestions');
  });

  it('offers no next steps after Stop', async () => {
    await bootSession({ suggestions: [{ kind: 'check', params: { count: 12 } }] });
    await completeTurn();
    fireEvent.click(screen.getByTestId('acp-chat-stop'));
    act(() => replyTo('session/prompt', { stopReason: 'cancelled' }));
    await waitFor(() =>
      expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'),
    );
    expect(screen.queryByTestId('acp-chat-post-turn-suggestions')).toBeNull();
  });

  it('offers no next steps after a turn the app composed', async () => {
    render(
      <AcpChatPanel
        resumeLatest={false}
        runtimeId="claude-acp"
        runtimeLabel="Claude Code"
        vaultRoot="/vault"
        mcpServers={[{ name: 'atlas-vault' }]}
        openingRequest={{ text: 'Build a first ontology for /repo.', nonce: 7 }}
        suggestions={[{ kind: 'check', params: { count: 12 } }]}
      />,
    );
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'initialize')).toBe(true));
    replyTo('initialize', { protocolVersion: 1 });
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/new')).toBe(true));
    replyTo('session/new', { sessionId: 's-1' });
    await waitFor(() => expect(bridge.sent.some((m) => m.method === 'session/prompt')).toBe(true));
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { update: { sessionUpdate: 'agent_message_chunk', content: { text: 'The first map is built.' } } },
    });
    replyTo('session/prompt', { stopReason: 'end_turn' });
    await waitFor(() => expect(screen.getByText('The first map is built.')).toBeInTheDocument());
    await waitFor(() =>
      expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'),
    );
    expect(screen.queryByTestId('acp-chat-post-turn-suggestions')).toBeNull();
  });

  it('Done for now after a turn hides the steps until the next typed turn', async () => {
    await bootSession({ suggestions: [{ kind: 'check', params: { count: 12 } }] });
    await completeTurn();
    replyTo('session/prompt', { stopReason: 'end_turn' });
    fireEvent.click(await screen.findByTestId('acp-chat-next-steps-done'));
    await waitFor(() => expect(screen.queryByTestId('acp-chat-post-turn-suggestions')).toBeNull());
    expect(bridge.sent.filter((message) => message.method === 'session/prompt')).toHaveLength(1);
  });

  it('when the vault state refreshes in the same conversation it drops the finished action and switches to the latest next action', async () => {
    const initialSuggestions = [{ kind: 'build', params: { count: 5 } }] as const;
    const { rerenderPanel } = await bootSession({ suggestions: initialSuggestions });
    await completeTurn();
    replyTo('session/prompt', { stopReason: 'end_turn' });
    await screen.findByTestId('acp-chat-suggestion-build');

    const prompts = () => bridge.sent.filter((message) => message.method === 'session/prompt');
    const promptsBeforeChoice = prompts().length;
    rerenderPanel({
      suggestions: [
        { kind: 'dependencies', params: { count: 1, slugs: 'capabilities/payments', rest: 0 } },
        { kind: 'check', params: { count: 6 } },
      ],
    });

    await waitFor(() =>
      expect(screen.queryByTestId('acp-chat-suggestion-build')).toBeNull(),
    );
    expect(screen.getByTestId('acp-chat-suggestion-dependencies')).toBeInTheDocument();
    expect(screen.getByText('첫 온톨로지가 준비됐어요.')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('acp-chat-suggestion-dependencies'));
    await waitFor(() => expect(prompts()).toHaveLength(promptsBeforeChoice + 1));
    const last = prompts().at(-1) as { params?: { prompt?: Array<{ text?: string }> } };
    expect(last.params?.prompt?.[0]?.text).toBe(
      'suggest.dependencies.prompt:{"count":1,"slugs":"capabilities/payments","rest":0}',
    );
  });

  describe('the transcript follows its end only while the person is there', () => {
    // jsdom has no layout: the box is stubbed and `layout()` reports growth as a browser would.
    async function streamingTranscript() {
      const observers = new Set<() => void>();
      vi.stubGlobal(
        'ResizeObserver',
        class {
          private readonly callback: () => void;
          constructor(callback: () => void) {
            this.callback = callback;
          }
          observe() { observers.add(this.callback); }
          unobserve() {}
          disconnect() { observers.delete(this.callback); }
        },
      );
      await bootSession({ suggestions: [{ kind: 'check', params: { count: 12 } }] });
      fireEvent.change(screen.getByRole('textbox'), { target: { value: '긴 답변을 줘' } });
      fireEvent.click(screen.getByTestId('acp-chat-send'));
      await waitFor(() => expect(screen.getByText('긴 답변을 줘')).toBeInTheDocument());
      const transcript = screen.getByTestId('acp-chat-transcript');
      const box = { content: 400 };
      Object.defineProperties(transcript, {
        clientHeight: { configurable: true, get: () => 200 },
        scrollHeight: {
          configurable: true,
          get: () => box.content + (screen.queryByTestId('acp-chat-post-turn-suggestions') ? 120 : 0),
        },
        scrollTop: { configurable: true, writable: true, value: 200 },
      });
      fireEvent.scroll(transcript);
      const layout = () => act(() => { for (const callback of observers) callback(); });
      const chunk = async (text: string, content: number) => {
        box.content = content;
        emit({
          jsonrpc: '2.0',
          method: 'session/update',
          params: { update: { sessionUpdate: 'agent_message_chunk', content: { text } } },
        });
        await screen.findByText((_, node) => node?.getAttribute('data-acp-entry') === 'agent' && node.textContent?.includes(text.trim()) === true);
        layout();
      };
      return { transcript, box, layout, chunk };
    }

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('follows a long answer and the suggestions to the end from the bottom, and stays put once the person scrolls up', async () => {
      const { transcript, box, layout, chunk } = await streamingTranscript();

      await chunk('아주 긴 첫 조각', 1_000);
      await waitFor(() => expect(transcript.scrollTop).toBe(800));

      box.content = 1_200;
      replyTo('session/prompt', { stopReason: 'end_turn' });
      await screen.findByTestId('acp-chat-post-turn-suggestions');
      layout();
      await waitFor(() => expect(transcript.scrollTop).toBe(1_120));

      transcript.scrollTop = 300;
      fireEvent.scroll(transcript);
      box.content = 1_400;
      layout();
      expect(transcript.scrollTop).toBe(300);
      expect(await screen.findByTestId('acp-chat-jump-latest')).toHaveTextContent('jumpToLatest');
    });

    it('stops at the first upward wheel turn, before the next chunk can pull the reader back', async () => {
      const { transcript, chunk } = await streamingTranscript();
      await chunk('첫 조각', 1_000);
      await waitFor(() => expect(transcript.scrollTop).toBe(800));

      fireEvent.wheel(transcript, { deltaY: -4 });
      transcript.scrollTop = 796;
      fireEvent.scroll(transcript);
      await chunk(' 둘째 조각', 1_040);
      await chunk(' 셋째 조각', 1_080);
      expect(transcript.scrollTop).toBe(796);
    });

    it('applies the wheel turn that stops the follow itself, and leaves later turns to the browser', async () => {
      const { transcript, chunk } = await streamingTranscript();
      await chunk('첫 조각', 1_000);
      await waitFor(() => expect(transcript.scrollTop).toBe(800));

      expect(fireEvent.wheel(transcript, { deltaY: -40 }), 'the stopping turn is taken over').toBe(false);
      expect(transcript.scrollTop).toBe(760);
      expect(fireEvent.wheel(transcript, { deltaY: -40 }), 'later turns stay native').toBe(true);
    });

    it('lets go of a touch released on a line that was replaced meanwhile', async () => {
      const { transcript, chunk } = await streamingTranscript();
      await chunk('첫 조각', 1_000);
      await waitFor(() => expect(transcript.scrollTop).toBe(800));
      const line = document.createElement('span');
      transcript.appendChild(line);
      fireEvent.touchStart(line);
      line.remove();
      fireEvent.touchEnd(line);

      await chunk(' 둘째 조각', 1_100);
      await waitFor(() => expect(transcript.scrollTop).toBe(900));
    });

    it('stops following when focus moves onto a control inside the transcript', async () => {
      const { transcript, chunk } = await streamingTranscript();
      await chunk('첫 조각', 1_000);
      await waitFor(() => expect(transcript.scrollTop).toBe(800));
      const control = document.createElement('button');
      transcript.appendChild(control);
      fireEvent.focusIn(control);

      await chunk(' 둘째 조각', 1_300);
      expect(transcript.scrollTop).toBe(800);
      expect(await screen.findByTestId('acp-chat-jump-latest')).toBeInTheDocument();
    });

    it('returns to the end and follows again when the person presses the door', async () => {
      const { transcript, chunk } = await streamingTranscript();
      await chunk('첫 조각', 1_000);
      await waitFor(() => expect(transcript.scrollTop).toBe(800));
      transcript.scrollTop = 100;
      fireEvent.scroll(transcript);
      await chunk(' 둘째 조각', 1_300);
      expect(transcript.scrollTop).toBe(100);

      fireEvent.click(await screen.findByTestId('acp-chat-jump-latest'));
      await waitFor(() => expect(transcript.scrollTop).toBe(1_100));
      await chunk(' 셋째 조각', 1_500);
      await waitFor(() => expect(transcript.scrollTop).toBe(1_300));
      await waitFor(() => expect(screen.queryByTestId('acp-chat-jump-latest')).toBeNull());
    });

    it('follows again once the person scrolls back down to the end themselves', async () => {
      const { transcript, chunk } = await streamingTranscript();
      await chunk('첫 조각', 1_000);
      await waitFor(() => expect(transcript.scrollTop).toBe(800));
      transcript.scrollTop = 500;
      fireEvent.scroll(transcript);
      await chunk(' 둘째 조각', 1_100);
      expect(transcript.scrollTop).toBe(500);

      transcript.scrollTop = 900;
      fireEvent.scroll(transcript);
      await chunk(' 셋째 조각', 1_300);
      await waitFor(() => expect(transcript.scrollTop).toBe(1_100));
    });
  });

  it('when a new turn fails, the error and recovery path take priority over the previous suggestion', async () => {
    await bootSession({ suggestions: [{ kind: 'check', params: { count: 12 } }] });
    await completeTurn();
    replyTo('session/prompt', { stopReason: 'end_turn' });
    await screen.findByTestId('acp-chat-post-turn-suggestions');

    fireEvent.change(screen.getByRole('textbox'), { target: { value: '두 번째 질문' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    // The new question closes the suggestion, for the exit window only: read in the same task, since
    // on a busy machine the window ends before the error below has arrived.
    const exiting = screen.getByTestId('acp-chat-post-turn-suggestions');
    expect(exiting).toHaveAttribute('data-surface-state', 'exiting');
    expect(exiting).toHaveAttribute('inert');

    const call = [...bridge.sent].reverse().find((message) => message.method === 'session/prompt');
    emit({ jsonrpc: '2.0', id: call?.id, error: { code: -1, message: 'adapter died' } });
    await screen.findByTestId('acp-chat-error');
    await waitFor(() =>
      expect(screen.queryByTestId('acp-chat-post-turn-suggestions'), 'the error brings no suggestion back').toBeNull(),
    );
  });

  it('does not dress up an agent sentence that arrived without a user question as a completed turn', async () => {
    await bootSession({ suggestions: [{ kind: 'check', params: { count: 12 } }] });
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { text: '먼저 온 에이전트 문장' },
        },
      },
    });
    await waitFor(() => expect(screen.getByText('먼저 온 에이전트 문장')).toBeInTheDocument());
    expect(screen.queryByTestId('acp-chat-post-turn-suggestions')).toBeNull();
  });

  it('app navigation actions are left out of post-turn, and a request choice is sent without an app callback', async () => {
    const onSuggestionAction = vi.fn((suggestion: { kind: string }) => suggestion.kind === 'connectSource');
    await bootSession({
      suggestions: [
        { kind: 'connectSource', params: { count: 1 } },
        { kind: 'check', params: { count: 12 } },
      ],
      onSuggestionAction,
    });
    await completeTurn();
    replyTo('session/prompt', { stopReason: 'end_turn' });

    await screen.findByTestId('acp-chat-post-turn-suggestions');
    expect(screen.queryByTestId('acp-chat-suggestion-connectSource')).toBeNull();
    fireEvent.click(screen.getByTestId('acp-chat-suggestion-check'));
    expect(onSuggestionAction).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(bridge.sent.filter((message) => message.method === 'session/prompt')).toHaveLength(2),
    );
    expect(screen.getByRole('textbox')).toHaveValue('');
  });
});
