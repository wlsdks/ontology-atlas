/**
 * How a tool call reads in the transcript: its act, target, count and outcome.
 * The fake agent and boot helpers live in `tests/helpers/acp-chat-panel-harness.tsx`.
 */
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import {
  bootSession,
  emit,
  replyTo,
  resetPanelHarness,
  startUserTurn,
  waitFor,
} from '@/tests/helpers/acp-chat-panel-harness';

afterEach(resetPanelHarness);

describe('chat panel: draws only what happened', () => {
  it('a tool line appears once the call is made, and its status only changes when told', async () => {
    await bootSession();
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: { sessionUpdate: 'tool_call', toolCallId: 'tc1', title: 'Read notes.md', kind: 'read', status: 'pending' },
      },
    });
    await waitFor(() => {
      const row = document.querySelector('[data-acp-entry="tool"]');
      expect(row).toHaveAttribute('data-tool-status', 'pending');
      expect(row).toHaveAttribute('data-tool-kind', 'read');
    });

    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { update: { sessionUpdate: 'tool_call_update', toolCallId: 'tc1', status: 'completed' } },
    });
    await waitFor(() =>
      expect(document.querySelector('[data-acp-entry="tool"]')).toHaveAttribute(
        'data-tool-status',
        'completed',
      ),
    );
    // The row count does not grow — it is the same tool call.
    expect(document.querySelectorAll('[data-acp-entry="tool"]')).toHaveLength(1);
  });

  it('renders an external connector call as a status-only trace line, with no invented meaning', async () => {
    /*
     * A connector's tools are somebody else's. The row may say **that** the call happened and how
     * it ended, and nothing more: translating `API-post-page` into a sentence of ours would make
     * the screen describe a Notion action in Atlas words, and it would keep describing it that way
     * on the day the tool changed. The vault's own outcome reading (「found N」) is withheld for the
     * same reason — we do not know the shape of somebody else's answer.
     */
    await bootSession();
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'ext1',
          title: 'mcp__notion__API-post-page',
          kind: 'other',
          status: 'in_progress',
          rawInput: { parent: { page_id: 'abc' } },
        },
      },
    });
    await waitFor(() => {
      const row = document.querySelector('[data-acp-entry="tool"]');
      expect(row).toHaveAttribute('data-tool-label', 'raw');
      expect(row).toHaveAttribute('data-tool-status', 'in_progress');
    });
    // The server prefix is stripped; the tool's own name is shown as it is.
    expect(document.querySelector('[data-tool-label-text]')?.textContent).toBe('API-post-page');
    // No vault node is claimed to have been touched by somebody else's tool.
    expect(document.querySelector('[data-testid="acp-chat-slug"]')).toBeNull();

    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call_update',
          toolCallId: 'ext1',
          status: 'completed',
          rawOutput: { content: [{ type: 'text', text: '{"object":"page"}' }] },
        },
      },
    });
    await waitFor(() =>
      expect(document.querySelector('[data-acp-entry="tool"]')).toHaveAttribute(
        'data-tool-status',
        'completed',
      ),
    );
    // A status word, not a count. `data-tool-outcome` holds a number only for the vault
    // server's own tools, whose answer shape we wrote and can therefore read.
    expect(document.querySelector('[data-acp-entry="tool"]')).toHaveAttribute(
      'data-tool-outcome',
      'done',
    );
  });

  it('stands the tool line in the transcript — no disclosure is created for a turn that only called tools', async () => {
    /*
     * The trace only works if it is read without being asked for. Folded away, a `0 found`
     * beside a confident paragraph costs a click nobody makes.
     */
    await bootSession();
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'tc-standing',
          title: 'mcp__atlas-vault__list_concepts',
          kind: 'read',
          status: 'pending',
        },
      },
    });
    await waitFor(() =>
      expect(document.querySelector('[data-acp-entry="tool"]')).toBeInTheDocument(),
    );
    expect(screen.queryByTestId('acp-chat-live-thought')).toBeNull();
  });

  it('says how much came back, using the number the tool itself reported', async () => {
    await bootSession();
    // A tool call only ever arrives inside a live turn, and a row reads 「running」 only there.
    await startUserTurn('go');
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'tc-count',
          title: 'mcp__atlas-vault__list_concepts',
          kind: 'read',
          status: 'pending',
          rawInput: { kind: 'domain' },
        },
      },
    });
    await waitFor(() =>
      expect(screen.getByTestId('acp-chat-tool-outcome').textContent).toContain(
        'toolOutcome.running',
      ),
    );

    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call_update',
          toolCallId: 'tc-count',
          status: 'completed',
          // Exactly what the live server answers: one text block of pretty-printed JSON.
          rawOutput: [{ type: 'text', text: JSON.stringify({ total: 8, nodes: [] }, null, 2) }],
        },
      },
    });
    await waitFor(() =>
      expect(document.querySelector('[data-acp-entry="tool"]')).toHaveAttribute(
        'data-tool-outcome',
        '8',
      ),
    );
    expect(screen.getByTestId('acp-chat-tool-outcome').textContent).toContain(
      'toolOutcome.found',
    );
  });

  it('prints a command call as its act followed by the command, once', async () => {
    await bootSession();
    await startUserTurn('go');
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'tc-command',
          title: 'rg --files src',
          kind: 'execute',
          status: 'completed',
          rawInput: { command: '/bin/zsh -lc "rg --files src"' },
        },
      },
    });
    await waitFor(() => expect(document.querySelector('[data-acp-entry="tool"]')).toBeInTheDocument());
    const row = document.querySelector('[data-acp-entry="tool"]');
    expect(row?.querySelector('[data-tool-label-text]')?.textContent).toBe('toolKind.execute');
    expect(screen.getByTestId('acp-chat-tool-target').textContent).toBe(' · rg --files src');
  });

  it('names and counts a vault call that arrives in the dotted spelling', async () => {
    await bootSession();
    await startUserTurn('go');
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'tc-dotted',
          title: 'mcp.atlas-vault.list_concepts',
          kind: 'execute',
          status: 'completed',
          rawInput: { server: 'atlas-vault', tool: 'list_concepts', arguments: { kind: 'domain' } },
          rawOutput: [{ type: 'text', text: JSON.stringify({ total: 4, nodes: [] }) }],
        },
      },
    });
    await waitFor(() =>
      expect(document.querySelector('[data-acp-entry="tool"]')).toHaveAttribute('data-tool-outcome', '4'),
    );
    const row = document.querySelector('[data-acp-entry="tool"]');
    expect(row).toHaveAttribute('data-tool-label', 'known');
    expect(row?.querySelector('[data-tool-label-text]')?.textContent).toBe('tool.read');
  });

  it('never puts a count beside a call that failed', async () => {
    await bootSession();
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'tc-fail',
          title: 'mcp__atlas-vault__add_relation',
          kind: 'other',
          status: 'failed',
          rawOutput: [{ type: 'text', text: JSON.stringify({ total: 8 }) }],
        },
      },
    });
    await waitFor(() =>
      expect(document.querySelector('[data-acp-entry="tool"]')).toHaveAttribute(
        'data-tool-outcome',
        'failed',
      ),
    );
  });

  it('marks only a running call, and says the outcome in words on the rest', async () => {
    await bootSession();
    // A tool call only ever arrives inside a live turn, and a row reads 「running」 only there.
    await startUserTurn('go');
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'tc-dot',
          title: 'mcp__atlas-vault__list_concepts',
          kind: 'read',
          status: 'pending',
        },
      },
    });
    await waitFor(() =>
      expect(document.querySelector('[data-acp-entry="tool"] [data-tool-running]')).toBeInTheDocument(),
    );

    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call_update',
          toolCallId: 'tc-dot',
          status: 'completed',
          rawOutput: [{ type: 'text', text: JSON.stringify({ total: 2 }) }],
        },
      },
    });
    // A mark that varies reads as a mark that means something; "done" is already in words.
    await waitFor(() =>
      expect(document.querySelector('[data-acp-entry="tool"] [data-tool-running]')).toBeNull(),
    );
  });

  it('sweeps the words of a running call and stills them once it lands', async () => {
    await bootSession();
    await startUserTurn('go');
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'tc-sweep',
          title: 'mcp__atlas-vault__list_concepts',
          kind: 'read',
          status: 'in_progress',
        },
      },
    });
    await waitFor(() =>
      expect(document.querySelector('[data-acp-entry="tool"] [data-tool-running]')).toBeInTheDocument(),
    );
    const row = () => document.querySelector('[data-acp-entry="tool"]')!;
    expect(row().querySelector('[data-tool-label-text]')).toHaveClass('acp-working-shimmer');
    expect(screen.getByTestId('acp-chat-tool-outcome')).toHaveClass('acp-working-shimmer');
    // The composer's status is the same live state, said in the same way.
    expect(screen.getByTestId('acp-status-words')).toHaveClass('acp-working-shimmer');

    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call_update',
          toolCallId: 'tc-sweep',
          status: 'completed',
          rawOutput: [{ type: 'text', text: JSON.stringify({ total: 3 }) }],
        },
      },
    });
    await waitFor(() => expect(row()).toHaveAttribute('data-tool-outcome', '3'));
    expect(row().querySelectorAll('.acp-working-shimmer')).toHaveLength(0);

    act(() => replyTo('session/prompt', { stopReason: 'end_turn' }));
    await waitFor(() =>
      expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'),
    );
    expect(screen.getByTestId('acp-status-words')).not.toHaveClass('acp-working-shimmer');
  });

  /**
   * A cancelled adapter simply stops reporting, so a row left open by Stop must not keep claiming
   * it is running.
   */
  it('an open tool line in a stopped turn does not insist it is still running', async () => {
    await bootSession();
    await startUserTurn('go');
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'tc-open',
          title: 'mcp__atlas-vault__list_concepts',
          kind: 'read',
          status: 'pending',
        },
      },
    });
    await waitFor(() =>
      expect(document.querySelector('[data-acp-entry="tool"] [data-tool-running]')).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByTestId('acp-chat-stop'));
    act(() => replyTo('session/prompt', { stopReason: 'cancelled' }));
    await waitFor(() =>
      expect(screen.getByTestId('acp-chat-panel')).toHaveAttribute('data-acp-status', 'ready'),
    );
    const row = document.querySelector('[data-acp-entry="tool"]')!;
    expect(row.querySelector('[data-tool-running]')).toBeNull();
    expect(row.getAttribute('data-tool-outcome')).toBe('unfinished');
    // Translations are stubbed to their keys here, so the row's own word is the assertion.
    expect(row).toHaveTextContent('toolOutcome.unfinished');
    expect(row).not.toHaveTextContent('toolOutcome.running');
  });

  it('reports the number our server gave, and zero is a number', async () => {
    await bootSession();
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'tc-none',
          title: 'mcp__atlas-vault__find_backlinks',
          kind: 'read',
          status: 'completed',
          rawOutput: [{ type: 'text', text: JSON.stringify({ total: 0, matches: [] }) }],
        },
      },
    });
    await waitFor(() =>
      expect(document.querySelector('[data-acp-entry="tool"]')).toHaveAttribute(
        'data-tool-outcome',
        '0',
      ),
    );
  });

  it('a search that found nothing says so, instead of reading like every other line', async () => {
    await bootSession();
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'tc-none-words',
          title: 'mcp__atlas-vault__find_backlinks',
          kind: 'read',
          status: 'completed',
          rawOutput: [{ type: 'text', text: JSON.stringify({ total: 0, matches: [] }) }],
        },
      },
    });
    const outcome = await screen.findByTestId('acp-chat-tool-outcome');
    // Not "0 found" — the long form is what pushes this row out of the number column.
    expect(outcome.textContent).toBe('toolOutcome.foundNone');
  });

  it('never prints a number a foreign tool happened to call total', async () => {
    await bootSession();
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'tc-foreign',
          title: 'Grep',
          kind: 'search',
          status: 'completed',
          // Somebody else's JSON. `total` there may be bytes, tokens, or a page index.
          rawOutput: [{ type: 'text', text: JSON.stringify({ total: 8, count: 2 }) }],
        },
      },
    });
    await waitFor(() =>
      expect(document.querySelector('[data-acp-entry="tool"]')).toHaveAttribute(
        'data-tool-outcome',
        'done',
      ),
    );
    expect(screen.getByTestId('acp-chat-tool-outcome').textContent).toBe('toolOutcome.done');
  });

  it('a call that did not land gets a seam, never a colour on the word', async () => {
    await bootSession();
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'tc-broke',
          title: 'mcp__atlas-vault__add_relation',
          kind: 'other',
          status: 'failed',
        },
      },
    });
    const row = await waitFor(() => {
      const domElement = document.querySelector('[data-acp-entry="tool"]');
      expect(domElement).not.toBeNull();
      return domElement!;
    });
    expect(row.className).toContain('border-[color:var(--color-danger-a50)]');
    // The ink stays tertiary: danger text against it measures 1.04:1.
    expect(row.className).toContain('text-[color:var(--color-text-tertiary)]');
    /*
     * The seam replaces the run's rule: the row is pulled out by the run's border plus padding and pays
     * the same padding back, so the red hairline lands on the grey one.
     */
    const run = row.closest('[data-acp-entry="tool-run"]');
    expect(run, 'a tool row outside its run has no rule to turn red').not.toBeNull();
    expect(run!.className).toContain('border-l');
    expect(run!.className).toContain('pl-2');
    expect(row.className).toContain('pl-2');
    // border-l (1) + pl-2 (8) = 9.
    expect(row.className).toContain('-ml-[9px]');
    expect(screen.getByTestId('acp-chat-tool-outcome').className).toContain(
      'font-[var(--font-weight-emphasis)]',
    );
  });

  it('draws consecutive calls on different targets as one run of standing rows', async () => {
    await bootSession();
    for (const [id, slug] of [
      ['r1', 'domains/order'],
      ['r2', 'domains/payment'],
      ['r3', 'domains/delivery'],
    ]) {
      emit({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          update: {
            sessionUpdate: 'tool_call',
            toolCallId: id,
            title: 'mcp__atlas-vault__get_concept',
            kind: 'read',
            status: 'completed',
            rawInput: { slug },
          },
        },
      });
    }
    await waitFor(() =>
      expect(document.querySelectorAll('[data-acp-entry="tool"]')).toHaveLength(3),
    );
    const runs = document.querySelectorAll('[data-acp-entry="tool-run"]');
    expect(runs).toHaveLength(1);
    expect(runs[0]).toHaveAttribute('data-tool-run-count', '3');
    expect(runs[0]).toHaveAttribute('data-tool-run-rows', '3');
    expect(document.querySelectorAll('[data-tool-repeat]')).toHaveLength(0);
  });

  /* Only repetition collapses: identical calls are one fact stated several times; the row says how many. */
  it('folds a run of identical calls onto one row that says how many', async () => {
    await bootSession();
    for (const id of ['r1', 'r2', 'r3', 'r4']) {
      emit({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          update: {
            sessionUpdate: 'tool_call',
            toolCallId: id,
            title: 'mcp__atlas-vault__get_concept',
            kind: 'read',
            status: 'completed',
            rawInput: { slug: 'domains/order' },
          },
        },
      });
    }
    await waitFor(() =>
      expect(document.querySelectorAll('[data-acp-entry="tool"]')).toHaveLength(1),
    );
    const run = document.querySelector('[data-acp-entry="tool-run"]')!;
    expect(run).toHaveAttribute('data-tool-run-count', '4');
    expect(run).toHaveAttribute('data-tool-run-rows', '1');
    const repeat = screen.getByTestId('acp-chat-tool-repeat');
    expect(repeat).toHaveTextContent('×4');
    // The multiplication sign is read aloud by nothing, so the count carries a stated name.
    expect(repeat).toHaveAttribute('aria-label', 'toolRepeat:{"count":4}');
  });

  it('a very long provider tool name never pushes the transcript sideways', async () => {
    /*
     * ⚠️ **`shrink-0` on the label was a promise the row could not keep** (measured at
     * `CHAT_WIDTH_MIN`, 320). Someone else's adapter is free to name a tool anything; a
     * 90-character title held its full width and the outcome column — the diagnostic half
     * of the row — was pushed off the right edge, where a dock has no horizontal scrollbar
     * to get it back.
     */
    await bootSession();
    const longTitle = `Run${'ExtremelyVerboseProviderToolName'.repeat(3)}`;
    expect(longTitle.length).toBeGreaterThan(90);
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'tc-long',
          title: longTitle,
          kind: 'execute',
          status: 'completed',
        },
      },
    });
    const row = await waitFor(() => {
      const domElement = document.querySelector('[data-acp-entry="tool"]');
      expect(domElement).not.toBeNull();
      return domElement as HTMLElement;
    });
    const label = row.querySelector('[data-tool-label-text]');
    expect(label, 'the label has no element of its own to constrain').not.toBeNull();
    // The row's own contract: the label yields, the outcome does not.
    expect(label!.className).toContain('truncate');
    expect(label!.className).toContain('min-w-0');
    expect(screen.getByTestId('acp-chat-tool-outcome').className).toContain('shrink-0');
  });

  it('frames a listing filter so it does not read as a concept that was read', async () => {
    await bootSession();
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'tc-kind',
          title: 'mcp__atlas-vault__list_concepts',
          kind: 'read',
          status: 'pending',
          rawInput: { kind: 'capability' },
        },
      },
    });
    const target = await screen.findByTestId('acp-chat-tool-target');
    expect(target.textContent).toContain('kind: capability');
  });

  it('names a target the vault does not hold yet as plain text, never as a map marker', async () => {
    await bootSession({ knownSlugs: new Set(['capabilities/invoice']) });
    emit({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'tc-new',
          title: 'mcp__atlas-vault__add_concept',
          kind: 'other',
          status: 'pending',
          rawInput: { slug: 'capabilities/not-yet-written' },
        },
      },
    });
    const target = await screen.findByTestId('acp-chat-tool-target');
    expect(target).toHaveAttribute('data-tool-target', 'name');
    expect(target.textContent).toContain('capabilities/not-yet-written');
    expect(screen.queryAllByTestId('acp-chat-slug')).toHaveLength(0);
  });
});
