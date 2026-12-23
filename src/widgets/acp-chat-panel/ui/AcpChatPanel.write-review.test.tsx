/**
 * A write the agent proposes: relation previews on the map, deferral, correction and work receipts;
 * the undo baseline a turn waits for; and the work record a finished or replayed tool leaves.
 * The fake agent and boot helpers live in `tests/helpers/acp-chat-panel-harness.tsx`.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CLAUDE_HISTORY } from '@/tests/fixtures/acp-session-load';
import {
  answerFor,
  bootSession,
  bridge,
  emit,
  mcpPermissionRequest,
  replyTo,
  resetPanelHarness,
  startUserTurn,
  waitFor,
} from '@/tests/helpers/acp-chat-panel-harness';
import type { TaskBaselineCaptureResult } from '@/features/acp-session';
import type { AcpWorkReceipt } from '@/shared/lib/meaning-transition/acp-work-receipt';
import { AcpChatPanel, type AcpOntologyRelationPreview } from './AcpChatPanel';

afterEach(resetPanelHarness);

describe('chat panel: the permission card really blocks', () => {
  it('sends a single relation change proposal to the map at once and links it in solid steps from approval to tool completion', async () => {
    const previews: Array<{
      sourceSlug: string;
      targetSlug: string;
      relationType: string;
      phase: 'draft' | 'committing';
    } | null> = [];
    await bootSession({
      onOntologyRelationPreviewChange: (preview) => previews.push(preview),
    });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '관계를 추가해줘' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    await waitFor(() =>
      expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'thinking'),
    );

    const rawInput = {
      from: 'capabilities/contextual-editing',
      to: 'domains/graph-modeling',
      type: 'depends_on',
      why: '지도 안 쓰기 흐름이 graph modeling 계약을 따른다.',
    };
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'tc9',
          title: 'mcp__atlas-vault__add_relation',
          kind: 'other',
          status: 'pending',
          rawInput,
        },
      },
    });
    emit(mcpPermissionRequest('mcp__atlas-vault__add_relation', 89, rawInput));

    await waitFor(() =>
      expect(previews.at(-1)).toEqual({
        sourceSlug: 'capabilities/contextual-editing',
        targetSlug: 'domains/graph-modeling',
        relationType: 'depends_on',
        phase: 'draft',
      }),
    );

    // Wait for the card itself: `previews` updates before the permission card mounts on a later render.
    fireEvent.click(await screen.findByTestId('acp-permission-allow'));
    await waitFor(() =>
      expect(previews.at(-1)).toEqual({
        sourceSlug: 'capabilities/contextual-editing',
        targetSlug: 'domains/graph-modeling',
        relationType: 'depends_on',
        phase: 'committing',
      }),
    );
    /*
     * The claim is an order, not a duration: the answer must not be sent until the commit motion is
     * entered, so an answer still absent here proves the guard held.
     */
    expect(
      answerFor(89),
      '확정 모션이 끝나기 전에 ACP 도구를 진행하면 빠른 쓰기에서 실선이 보이지 않는다',
    ).toBeUndefined();
    await waitFor(() =>
      expect(answerFor(89)).toEqual({ outcome: 'selected', optionId: 'allow' }),
    );

    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: { sessionUpdate: 'tool_call_update', toolCallId: 'some-other-tool', status: 'completed' },
      },
    });
    await waitFor(() => expect(previews.at(-1)?.phase).toBe('committing'));

    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: { sessionUpdate: 'tool_call_update', toolCallId: 'tc9', status: 'completed' },
      },
    });
    await waitFor(() => expect(previews.at(-1)).toBeNull());
  });

  it('rejecting a relation change withdraws the map proposal at once, without solid steps', async () => {
    const previews: Array<AcpOntologyRelationPreview | null> = [];
    await bootSession({
      onOntologyRelationPreviewChange: (preview) => previews.push(preview),
    });
    await startUserTurn('관계 변경을 검토해줘');
    emit(
      mcpPermissionRequest('mcp__atlas-vault__add_relation', 91, {
        from: 'capabilities/contextual-editing',
        to: 'domains/graph-modeling',
        type: 'depends_on',
      }),
    );
    await waitFor(() => expect(previews.at(-1)?.phase).toBe('draft'));

    fireEvent.click(screen.getByTestId('acp-permission-reject'));

    await waitFor(() => expect(previews.at(-1)).toBeNull());
    expect(previews.some((preview) => preview?.phase === 'committing')).toBe(false);
    expect(answerFor(91)).toEqual({ outcome: 'selected', optionId: 'reject' });
  });

  it('rejects the old proposal and preserves an unrelated draft when preparing a correction without sending it', async () => {
    await bootSession();
    await startUserTurn('Keep the refund exception');
    emit(mcpPermissionRequest('mcp__atlas-vault__patch_concept', 191, {
      slug: 'capabilities/refund', expected_mtime: 100, body: 'Incorrect unconditional refund',
    }));
    await screen.findByTestId('task-review-correct');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'My unrelated draft' } });
    const promptsBefore = bridge.sent.filter((row) => row.method === 'session/prompt').length;
    fireEvent.click(screen.getByTestId('task-review-correct'));
    await waitFor(() => expect(answerFor(191)).toEqual({ outcome: 'selected', optionId: 'reject' }));
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toContain('My unrelated draft\n\npermission.correctionDraft:');
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toContain('capabilities/refund');
    expect(bridge.sent.filter((row) => row.method === 'session/prompt')).toHaveLength(promptsBefore);
  });

  it('keeps the rejected proposal immutable and binds a user-sent correction to a distinct request', async () => {
    await bootSession();
    await startUserTurn('Keep the refund exception');
    const original = { slug: 'capabilities/refund', expected_mtime: 100, body: 'Incorrect unconditional refund' };
    emit(mcpPermissionRequest('mcp__atlas-vault__patch_concept', 291, original));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Existing draft' } });
    fireEvent.click(await screen.findByTestId('task-review-correct'));
    await waitFor(() => expect(answerFor(291)).toEqual({ outcome: 'selected', optionId: 'reject' }));
    expect(original.body).toBe('Incorrect unconditional refund');
    expect(screen.queryByTestId('task-review-meaning-accept')).not.toBeInTheDocument();

    act(() => replyTo('session/prompt', { stopReason: 'end_turn' }));
    await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
    const composer = screen.getByRole('textbox');
    expect((composer as HTMLTextAreaElement).value).toContain('Existing draft');
    await startUserTurn('Correct it: refund only after capture.');
    expect(bridge.sent.filter((row) => row.method === 'session/prompt')).toHaveLength(2);

    emit(mcpPermissionRequest('mcp__atlas-vault__patch_concept', 292, {
      slug: 'capabilities/refund', expected_mtime: 100, body: 'Refund only after capture.',
    }));
    // Re-query rather than holding the first node: the panel re-renders as the replacement
    // request settles, and under a loaded parallel run that node is detached by the time the
    // matcher reads it (the same flake as the deferred-request test above).
    await waitFor(() => expect(screen.getByTestId('acp-permission-allow')).toBeInTheDocument());
    expect(answerFor(292)).toBeUndefined();
    expect(answerFor(291)).toEqual({ outcome: 'selected', optionId: 'reject' });
    // The review card's own controls arrive with the card, not with the permission buttons.
    fireEvent.click(await screen.findByTestId('task-review-depth-details'));
    await waitFor(() =>
      expect(screen.getByTestId('acp-ontology-change-review')).toHaveTextContent('Refund only after capture.'),
    );
    expect(screen.queryByTestId('task-review-meaning-accept')).not.toBeInTheDocument();
  });

  it('defers and resumes the same live request without answering it', async () => {
    await bootSession();
    await startUserTurn('Review the refund exception');
    emit(mcpPermissionRequest('mcp__atlas-vault__patch_concept', 192, {
      slug: 'capabilities/refund', expected_mtime: 100, body: 'Review later',
    }));
    fireEvent.click(await screen.findByTestId('task-review-defer'));
    expect(screen.getByTestId('acp-permission-deferred')).toBeInTheDocument();
    expect(screen.queryByTestId('acp-permission-allow')).not.toBeInTheDocument();
    expect(answerFor(192)).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'permission.resumeReview' }));
    expect(screen.getByTestId('acp-permission-allow')).toBeInTheDocument();
    expect(answerFor(192)).toBeUndefined();
    fireEvent.click(screen.getByTestId('acp-permission-reject'));
    await waitFor(() => expect(answerFor(192)).toEqual({ outcome: 'selected', optionId: 'reject' }));
  });

  it('a turn stopped before the agent said anything leaves one line under the request, and the next turn clears it', async () => {
    await bootSession();
    await startUserTurn('Read the wiki');
    expect(screen.queryByTestId('acp-turn-stopped')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('acp-chat-stop'));
    act(() => replyTo('session/prompt', { stopReason: 'cancelled' }));
    await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
    expect(await screen.findByTestId('acp-turn-stopped')).toHaveTextContent('stoppedBeforeAnswer');
    await startUserTurn('Read it again');
    expect(screen.queryByTestId('acp-turn-stopped')).not.toBeInTheDocument();
  });

  it('a turn stopped midway says so, for a cut answer reads as a whole one', async () => {
    await bootSession();
    await startUserTurn('Read the wiki');
    emit({ method: 'session/update', params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Reading…' } } } });
    fireEvent.click(screen.getByTestId('acp-chat-stop'));
    act(() => replyTo('session/prompt', { stopReason: 'cancelled' }));
    await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
    expect(screen.getByTestId('acp-turn-stopped')).toHaveTextContent('stoppedMidway');
  });

  it('cancels a deferred request and does not defer a later request with the same tool call id', async () => {
    await bootSession();
    await startUserTurn('Review the first request');
    emit(mcpPermissionRequest('mcp__atlas-vault__patch_concept', 193, {
      slug: 'capabilities/refund', expected_mtime: 100, body: 'First',
    }));
    fireEvent.click(await screen.findByTestId('task-review-defer'));
    fireEvent.click(screen.getByTestId('acp-chat-stop'));
    await waitFor(() => expect(answerFor(193)).toEqual({ outcome: 'cancelled' }));
    act(() => replyTo('session/prompt', { stopReason: 'cancelled' }));
    await waitFor(() => expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'));
    await startUserTurn('Review the replacement request');
    emit(mcpPermissionRequest('mcp__atlas-vault__patch_concept', 194, {
      slug: 'capabilities/refund', expected_mtime: 100, body: 'Replacement',
    }));
    /* Re-query on each poll: the panel re-renders as the replacement settles and detaches the node. */
    await waitFor(() => expect(screen.getByTestId('acp-permission-allow')).toBeInTheDocument());
    expect(screen.queryByTestId('acp-permission-deferred')).not.toBeInTheDocument();
    expect(answerFor(194)).toBeUndefined();
  });

  /**
   * jsdom has no layout, so this pins the structure: the panel caps the card's height, the card scrolls
   * only its reading matter, and the decision row sits after that scroller.
   */
  /**
   * ⚠️ **A turn blocked on this card is not thinking.** Measured in the rendered panel, both
   * catalogues: with the card on screen the footer read 「Thinking」 and its clock kept counting,
   * beside a Stop button, while the agent had produced nothing since it asked and could produce
   * nothing until the person answered. The panel was reporting its own wait as the agent's work.
   * The session's own state is untouched — `data-acp-status` is still `thinking` — and only the
   * word a person reads changes.
   */
  it('says in words that it is waiting and leaves the session state alone', async () => {
    await bootSession();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '관계를 정리해줘' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));

    const panel = screen.getByTestId('acp-chat-panel');
    const badge = document.querySelector('[data-acp-status-badge]') as HTMLElement;
    expect(badge.getAttribute('data-acp-status-badge')).toBe('thinking');

    emit(
      mcpPermissionRequest('mcp__atlas-vault__add_relation', 98, {
        from: 'capabilities/a',
        to: 'domains/b',
        type: 'relates',
        why: '같은 흐름이라서',
      }),
    );
    await screen.findByTestId('acp-permission-card');

    await waitFor(() => {
      expect(
        (document.querySelector('[data-acp-status-badge]') as HTMLElement).getAttribute('data-acp-status-badge'),
      ).toBe('awaiting');
    });
    expect(document.querySelector('[data-acp-status-badge]')!.textContent).toContain('status.awaiting');
    // The protocol state is what it was; only the sentence changed.
    expect(panel.getAttribute('data-acp-status')).toBe('thinking');
  });

  it('the two answer buttons stay outside the scroll area even when the permission card gets long', async () => {
    await bootSession();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '관계를 정리해줘' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    emit(
      mcpPermissionRequest('mcp__atlas-vault__add_relation', 97, {
        from: 'capabilities/a',
        to: 'domains/b',
        type: 'relates',
        why: '같은 흐름이라서',
      }),
    );
    const card = await screen.findByTestId('acp-permission-card');
    const scroller = screen.getByTestId('acp-permission-body-scroll');
    const reject = screen.getByTestId('acp-permission-reject');
    const allow = screen.getByTestId('acp-permission-allow');

    expect(scroller.className).toContain('overflow-y-auto');
    expect(scroller.className).toContain('atlas-scroll-quiet');
    expect(scroller.contains(reject)).toBe(false);
    expect(scroller.contains(allow)).toBe(false);
    expect(card.contains(reject)).toBe(true);
    // The card yields its own height rather than the panel's, so the transcript is not evicted.
    expect(card.className).toContain('max-h-full');
    expect(card.closest('[data-surface-state]')?.className).toContain('max-h-[70%]');
  });

  it('sends the human decision on an ontology write and the final tool state out as a work receipt', async () => {
    const receipts: AcpWorkReceipt[] = [];
    await bootSession({ onWorkReceipt: (receipt) => receipts.push(receipt) });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '관계를 정리해줘' } });
    fireEvent.click(screen.getByTestId('acp-chat-send'));
    const rawInput = {
      from: 'capabilities/a',
      to: 'domains/b',
      type: 'relates',
      why: '같은 흐름이라서',
    };
    emit(mcpPermissionRequest('mcp__atlas-vault__add_relation', 96, rawInput));
    await waitFor(() => expect(screen.getByTestId('acp-permission-card')).toBeInTheDocument());
    // Wait for the card itself: `previews` updates before the permission card mounts on a later render.
    fireEvent.click(await screen.findByTestId('acp-permission-allow'));

    await waitFor(() => expect(receipts.at(-1)).toMatchObject({
      request: '관계를 정리해줘',
      tool: 'add_relation',
      decision: 'allowed',
      result: 'pending',
    }));
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: { sessionUpdate: 'tool_call_update', toolCallId: 'tc9', status: 'completed' },
      },
    });
    await waitFor(() => expect(receipts.at(-1)?.result).toBe('completed'));
    expect(receipts.at(-1)?.items[0].relation?.to).toBe('domains/b');
  });

  it('a rejected change closes at once with a not-executed receipt', async () => {
    const receipts: AcpWorkReceipt[] = [];
    await bootSession({ onWorkReceipt: (receipt) => receipts.push(receipt) });
    await startUserTurn('새 개념 제안을 검토해줘');
    emit(mcpPermissionRequest('mcp__atlas-vault__add_concept', 97, {
      slug: 'capabilities/not-created',
      kind: 'capability',
      title: 'Not Created',
    }));
    await waitFor(() => expect(screen.getByTestId('acp-permission-card')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('acp-permission-reject'));

    await waitFor(() => expect(receipts).toHaveLength(1));
    expect(receipts[0]).toMatchObject({
      decision: 'rejected',
      result: 'not-run',
      tool: 'add_concept',
    });
  });

  it('multiple relation requests show every row and send only the one chosen row to the map', async () => {
    const previews: Array<AcpOntologyRelationPreview | null> = [];
    await bootSession({
      onOntologyRelationPreviewChange: (preview) => previews.push(preview),
    });
    await startUserTurn('여러 관계 제안을 검토해줘');
    emit(
      mcpPermissionRequest('mcp__atlas-vault__add_relations', 90, {
        relations: [
          { from: 'capabilities/a', to: 'domains/one', type: 'depends_on', why: '첫 이유' },
          { from: 'capabilities/b', to: 'domains/two', type: 'contains', why: '둘째 이유' },
        ],
      }),
    );
    await waitFor(() => expect(screen.getByTestId('acp-permission-card')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('task-review-depth-details'));
    const rows = screen.getAllByTestId('acp-ontology-change-item');
    expect(rows).toHaveLength(2);
    expect(rows[1]).toHaveTextContent('domains/two');
    expect(previews.at(-1)).toEqual({
      sourceSlug: 'capabilities/a',
      targetSlug: 'domains/one',
      relationType: 'depends_on',
      phase: 'draft',
    });

    fireEvent.click(screen.getByTestId('acp-ontology-change-item-1'));
    await waitFor(() => expect(previews.at(-1)).toEqual({
      sourceSlug: 'capabilities/b',
      targetSlug: 'domains/two',
      relationType: 'contains',
      phase: 'draft',
    }));
    fireEvent.click(screen.getByTestId('task-review-depth-summary'));
    const summary = screen.getByTestId('task-review-summary');
    expect(summary).toHaveTextContent('capabilities/b');
    expect(summary).toHaveTextContent('contains');
    expect(summary).toHaveTextContent('domains/two');
    expect(summary).toHaveTextContent('둘째 이유');
    expect(screen.getByTestId('task-review-batch-remaining')).toHaveTextContent('1');
  });

  it('a bulk ontology build is allowed in one go only after every concept proposal has been shown', async () => {
    await bootSession();
    await startUserTurn('저장소 온톨로지를 구축해줘');
    emit(
      mcpPermissionRequest('mcp__atlas-vault__add_concepts', 91, {
        concepts: [
          { slug: 'domains/orders', kind: 'domain', title: 'Orders' },
          { slug: 'capabilities/create-order', kind: 'capability', title: 'Create Order', domain: 'domains/orders' },
        ],
      }),
    );

    await waitFor(() => expect(screen.getByTestId('acp-permission-card')).toBeInTheDocument());
    expect(answerFor(91), 'ACP must not keep running before the whole proposal has been reviewed').toBeUndefined();
    fireEvent.click(screen.getByTestId('task-review-depth-details'));
    const rows = screen.getAllByTestId('acp-ontology-change-item');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('domains/orders');
    expect(rows[1]).toHaveTextContent('capabilities/create-order');

    fireEvent.click(screen.getByTestId('acp-permission-allow'));
    await waitFor(() => expect(answerFor(91)).toEqual({ outcome: 'selected', optionId: 'allow' }));
  });

  it('opens a queued second write as a new card with focus on its title', async () => {
    await bootSession();
    await startUserTurn('rename two concepts');
    const patch = (id: number, toolCallId: string, slug: string) => {
      const request = mcpPermissionRequest('mcp__atlas-vault__patch_concept', id, { slug, frontmatter: { title: `${slug} renamed` } });
      return { ...request, params: { ...request.params, toolCall: { ...request.params.toolCall, toolCallId } } };
    };
    emit(patch(101, 'tc-first', 'capabilities/first'));
    emit(patch(102, 'tc-second', 'capabilities/second'));

    await waitFor(() => expect(screen.getByTestId('task-review-scope')).toHaveTextContent('capabilities/first'));
    const first = screen.getByTestId('acp-permission-card');
    fireEvent.click(screen.getByTestId('acp-permission-allow'));
    await waitFor(() => expect(answerFor(101)).toEqual({ outcome: 'selected', optionId: 'allow' }));

    await waitFor(() => expect(screen.getByTestId('task-review-scope')).toHaveTextContent('capabilities/second'));
    const second = screen.getByTestId('acp-permission-card');
    expect(second).not.toBe(first);
    expect(second).not.toHaveAttribute('inert');
    expect(screen.queryByTestId('acp-permission-answered')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(second.querySelector('#acp-permission-title')));
    expect(answerFor(102)).toBeUndefined();
  });

});

describe('a write turn waits for its undo baseline before the agent hears the request', () => {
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
});

describe('a finished tool reaches the work record once', () => {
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
});

/* A resumed conversation is told again by the agent before `session/load` answers; none of it is live. */
describe('a resumed conversation', () => {
  const CONVERSATION = { sessionId: 's-past', cwd: '/vault', title: 'What takes money?', updatedAt: '2026-12-18T09:00:00.000Z' };

  const tell = (updates: readonly Record<string, unknown>[], sessionId = 's-past') => act(async () => {
    for (const update of updates) emit({ jsonrpc: '2.0', method: 'session/update', params: { sessionId, update } });
  });
  const answerLoad = () => act(async () => { replyTo('session/load', {}); });
  const status = () => screen.getByTestId('acp-chat-panel').getAttribute('data-acp-status');
  /** The transcript as a person reads it: whose line it is and its words, or a call and how it ended. */
  const transcript = () => [...document.querySelectorAll<HTMLElement>('[data-acp-entry]:not([data-acp-entry="tool-run"])')].map((entry) =>
    entry.dataset.acpEntry === 'tool' ? `tool ${entry.dataset.toolOutcome}` : `${entry.dataset.acpEntry}: ${entry.textContent}`);

  /** The panel with the agent asked to load the folder's latest conversation, and waiting for it. */
  async function loading(props: Partial<ComponentProps<typeof AcpChatPanel>> = {}) {
    render(<AcpChatPanel runtimeId="claude-acp" runtimeLabel="Claude Code" vaultRoot="/vault" mcpServers={[{ name: 'atlas-vault' }]} resumeLatest {...props} />);
    await waitFor(() => expect(bridge.sent.some((message) => message.method === 'initialize')).toBe(true));
    replyTo('initialize', { protocolVersion: 1 });
    await waitFor(() => expect(bridge.sent.some((message) => message.method === 'session/list')).toBe(true));
    replyTo('session/list', { sessions: [CONVERSATION] });
    await waitFor(() => expect(bridge.sent.some((message) => message.method === 'session/load')).toBe(true));
  }

  const CLAUDE_TRANSCRIPT = [
    'user: What takes money?',
    // The finished turn's one thought stands behind its button, as in a live conversation.
    'tool done',
    'agent: A charge does.',
    'user: Write it down.',
    'tool done',
    'agent: Written.',
    // It never ended, and it does not run now.
    'tool unfinished',
  ];

  it('moves no map, records no work and shows no working state, and the next turn is live again', async () => {
    const heard = { onMapIntent: vi.fn(), onWorkReceipt: vi.fn(), onTerminalToolObservation: vi.fn(), onTurnToolActivityChange: vi.fn(), onTurnStarted: vi.fn(() => null) };
    await loading({ ...heard, knownSlugs: new Set(['capabilities/charge']) });
    // Only the first turn, so its read of one concept is the last thing the conversation did.
    await tell(CLAUDE_HISTORY.slice(0, 5));
    await answerLoad();
    await waitFor(() => expect(status()).toBe('ready'));
    expect(heard.onMapIntent).not.toHaveBeenCalled();
    expect(heard.onWorkReceipt).not.toHaveBeenCalled();
    expect(heard.onTerminalToolObservation).not.toHaveBeenCalled();
    expect(heard.onTurnToolActivityChange.mock.calls.filter(([activity]) => activity !== null)).toEqual([]);
    expect(heard.onTurnStarted).not.toHaveBeenCalled();
    expect(screen.queryByTestId('acp-permission-card')).toBeNull();

    await startUserTurn('And what pays it back?');
    await tell([{ ...CLAUDE_HISTORY[2], toolCallId: 'toolu_9' }, { ...CLAUDE_HISTORY[3], toolCallId: 'toolu_9' }]);
    expect(heard.onMapIntent).toHaveBeenCalledWith({ kind: 'focus', slug: 'capabilities/charge', toolCallId: 'toolu_9' });
    expect(heard.onTerminalToolObservation).toHaveBeenCalledTimes(1);
    expect(transcript().slice(0, 3)).toEqual(CLAUDE_TRANSCRIPT.slice(0, 3));
  });

  it('keeps what came of a history cut short, and says it was cut short', async () => {
    await loading();
    await tell(CLAUDE_HISTORY.slice(0, 5));
    const load = bridge.sent.findLast((message) => message.method === 'session/load');
    await act(async () => { emit({ jsonrpc: '2.0', id: load?.id, error: { code: -32603, message: 'Session s-past is closing' } }); });
    await waitFor(() => expect(bridge.sent.some((message) => message.method === 'session/new')).toBe(true));
    replyTo('session/new', { sessionId: 's-new' });
    await waitFor(() => expect(status()).toBe('ready'));
    expect(transcript()).toEqual([...CLAUDE_TRANSCRIPT.slice(0, 3), 'notice: notice.replayCutShort']);
  });
});
