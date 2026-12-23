import { describe, expect, it, vi } from 'vitest';

import { groupEvents } from './group-events';
import type { AcpEvent } from '@/features/acp-session/model/use-acp-session';

const tool = (id: string, overrides: Partial<Extract<AcpEvent, { kind: 'tool' }>> = {}): AcpEvent => ({
  kind: 'tool',
  id,
  title: `t-${id}`,
  toolKind: 'other',
  status: 'completed',
  ...overrides,
});
/** Same name, same input, same answer — only the call id differs, as it does on the wire. */
const sameCall = (id: string): AcpEvent =>
  tool(id, { title: 'read', rawInput: { slug: 'domains/order' }, rawOutput: { found: 1 } });
const thought = (id: string): AcpEvent => ({ kind: 'thought', id, text: `thought-${id}` });
const agent = (id: string): AcpEvent => ({ kind: 'agent', id, text: `answer-${id}` });
const user = (id: string): AcpEvent => ({ kind: 'user', id, text: `question-${id}` });

const kinds = (events: readonly AcpEvent[]) => groupEvents(events).map((item) => item.kind);
/**
 * Every event id in drawn order, including those inside a thinking disclosure. `ids` below reports a
 * work group as its first thought's id alone, so it cannot see a later thought swallowed by a group.
 */
const drawnIds = (events: readonly AcpEvent[]) =>
  groupEvents(events).flatMap((item) =>
    item.kind === 'event'
      ? [item.event.id]
      : item.kind === 'toolRun'
        ? item.rows.map((row) => row.event.id)
        : item.events.map((event) => event.id),
  );
const ids = (events: readonly AcpEvent[]) =>
  groupEvents(events).flatMap((item) =>
    item.kind === 'event'
      ? [item.event.id]
      : item.kind === 'toolRun'
        ? item.rows.map((row) => row.event.id)
        : [item.id],
  );

describe('groupEvents — consecutive tool calls read as one run', () => {
  /*
   * Standing rows won the diagnosis, then cost the transcript its shape: four dim lines
   * with nothing tying them together read as four unrelated interruptions. One left rule
   * down the side says "this is one stretch of work" without folding any of it away.
   */
  it('collects tool calls that arrived back to back into one run', () => {
    const out = groupEvents([user('u'), tool('a'), tool('b'), tool('c'), agent('m')]);
    expect(out.map((item) => item.kind)).toEqual(['event', 'toolRun', 'event']);
    const run = out[1];
    expect(run.kind === 'toolRun' && run.rows.map((row) => row.event.id)).toEqual([
      'a',
      'b',
      'c',
    ]);
    expect(run.kind === 'toolRun' && run.rows.every((row) => row.repeat === 1)).toBe(true);
    expect(run.kind === 'toolRun' && run.count).toBe(3);
  });

  it('closes the run at the answer and opens a new one after it', () => {
    const out = groupEvents([user('u'), tool('a'), agent('m1'), tool('b'), agent('m2')]);
    expect(out.map((item) => item.kind)).toEqual([
      'event',
      'toolRun',
      'event',
      'toolRun',
      'event',
    ]);
  });

  it('gives a lone tool call a run of its own — one rule, not a special case', () => {
    const out = groupEvents([user('u'), tool('a'), agent('m')]);
    const run = out.find((item) => item.kind === 'toolRun');
    expect(run?.kind === 'toolRun' && run.rows).toHaveLength(1);
  });
});

describe('groupEvents — only repetition collapses', () => {
  it('folds three identical calls onto one row that says how many', () => {
    const out = groupEvents([
      user('u'),
      sameCall('a'),
      sameCall('b'),
      sameCall('c'),
      agent('m'),
    ]);
    const run = out.find((item) => item.kind === 'toolRun');
    expect(run?.kind === 'toolRun' && run.rows).toHaveLength(1);
    expect(run?.kind === 'toolRun' && run.rows[0].repeat).toBe(3);
    // Every call is still counted; the run block reports the calls, the row reports the fold.
    expect(run?.kind === 'toolRun' && run.count).toBe(3);
  });

  it('leaves a pair standing — a ×2 badge costs a line to save a line', () => {
    const out = groupEvents([user('u'), sameCall('a'), sameCall('b'), agent('m')]);
    const run = out.find((item) => item.kind === 'toolRun');
    expect(run?.kind === 'toolRun' && run.rows.map((row) => row.repeat)).toEqual([1, 1]);
  });

  it('never merges a distinct outcome into its identical neighbours', () => {
    const empty = tool('c', {
      title: 'read',
      rawInput: { slug: 'domains/order' },
      rawOutput: { found: 0 },
    });
    const out = groupEvents([
      user('u'),
      sameCall('a'),
      sameCall('b'),
      empty,
      sameCall('d'),
      agent('m'),
    ]);
    const run = out.find((item) => item.kind === 'toolRun');
    // Nothing reaches three in a row, so the row that found nothing keeps its own line.
    expect(run?.kind === 'toolRun' && run.rows.map((row) => row.event.id)).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
  });

  it('never merges a different target, which is the evidence the row exists for', () => {
    const other = tool('c', {
      title: 'read',
      rawInput: { slug: 'domains/payment' },
      rawOutput: { found: 1 },
    });
    const out = groupEvents([user('u'), sameCall('a'), sameCall('b'), other, agent('m')]);
    const run = out.find((item) => item.kind === 'toolRun');
    expect(run?.kind === 'toolRun' && run.rows).toHaveLength(3);
  });

  it('restarts the run when something else happened in between', () => {
    // Three identical calls exist, but not adjacently: a second attempt is not a repetition.
    const out = groupEvents([
      user('u'),
      sameCall('a'),
      sameCall('b'),
      agent('m1'),
      sameCall('c'),
      agent('m2'),
    ]);
    const runs = out.filter((item) => item.kind === 'toolRun');
    expect(runs).toHaveLength(2);
    expect(runs.every((run) => run.kind === 'toolRun' && run.rows.every((row) => row.repeat === 1))).toBe(true);
  });
});

describe('groupEvents — a tool call stands where it happened', () => {
  it('never folds a tool call into the thinking disclosure', () => {
    /*
     * The whole point of the trace: one dim standing line per call, so a wrong answer is
     * diagnosable without a click. A tool row hidden behind a disclosure cannot do that.
     */
    const out = groupEvents([user("u"), thought("a"), tool("b"), agent("m")]);
    const group = out.find((item) => item.kind === 'workGroup');
    expect(group?.kind === 'workGroup' && group.events.map((event) => event.id)).toEqual(['a']);
    expect(ids([user('u'), thought('a'), tool('b'), agent('m')])).toEqual(['u', 'a', 'b', 'm']);
  });

  it('keeps tool calls in the order they arrived, between the answers they preceded', () => {
    expect(ids([user('u'), tool('a'), agent('m1'), tool('b'), agent('m2')])).toEqual([
      'u',
      'a',
      'm1',
      'b',
      'm2',
    ]);
  });

  it('does not draw a thought above the call it actually followed', () => {
    /*
     * Order is this column's claim about cause: a disclosure must not reach back past a call
     * to take a later thought.
     */
    const turn = [user('u'), thought('one'), tool('read'), thought('three'), agent('m')];
    expect(drawnIds(turn)).toEqual(['u', 'one', 'read', 'three', 'm']);
    const groups = groupEvents(turn).filter((item) => item.kind === 'workGroup');
    expect(groups).toHaveLength(2);
    expect(groups.map((group) => (group.kind === 'workGroup' ? group.events.length : -1))).toEqual([
      1, 1,
    ]);
  });

  it('counts a disclosure by the thinking it actually holds', () => {
    /* The header says "N steps"; N is the thoughts under that arrow, never the turn's total. */
    const groups = groupEvents([
      user('u'),
      thought('one'),
      thought('two'),
      tool('read'),
      thought('four'),
      agent('m'),
    ]).filter((item) => item.kind === 'workGroup');
    expect(groups.map((group) => (group.kind === 'workGroup' ? group.events.length : -1))).toEqual([
      2, 1,
    ]);
  });

  it('makes no thinking disclosure at all for a turn that only called tools', () => {
    expect(kinds([user('u'), tool('a'), agent('m')])).toEqual([
      'event',
      'toolRun',
      'event',
    ]);
  });
});

describe('groupEvents — thinking stays separated from the answer', () => {
  it('collects one stretch of thinking into one disclosure', () => {
    const out = groupEvents([user('u'), thought('a'), thought('b'), agent('m1')]);
    expect(out.map((item) => item.kind)).toEqual(['event', 'workGroup', 'event']);
    expect(out[1].kind === 'workGroup' && out[1].events.map((event) => event.id)).toEqual([
      'a',
      'b',
    ]);
  });

  it('opens a second disclosure for thinking that resumes after an answer', () => {
    const out = groupEvents([user('u'), thought('a'), agent('m1'), thought('c'), agent('m2')]);
    expect(out.map((item) => item.kind)).toEqual([
      'event',
      'workGroup',
      'event',
      'workGroup',
      'event',
    ]);
    expect(drawnIds([user('u'), thought('a'), agent('m1'), thought('c'), agent('m2')])).toEqual([
      'u',
      'a',
      'm1',
      'c',
      'm2',
    ]);
  });

  it('separates it from the body even when there is only one thought', () => {
    expect(kinds([user('u'), thought('a'), agent('m')])).toEqual([
      'event',
      'workGroup',
      'event',
    ]);
  });

  it('starts a new disclosure at the next user message', () => {
    expect(
      kinds([user('u1'), thought('a'), agent('m1'), user('u2'), thought('b'), agent('m2')]),
    ).toEqual(['event', 'workGroup', 'event', 'event', 'workGroup', 'event']);
  });

  it('makes nothing out of nothing', () => {
    expect(groupEvents([])).toEqual([]);
  });
});

describe('groupEvents — a render does not re-read what it already read', () => {
  it('reads each call once however often the transcript is grouped again', () => {
    const events = [user('u'), sameCall('a'), sameCall('b'), sameCall('c'), agent('m')];
    const stringify = vi.spyOn(JSON, 'stringify');
    try {
      groupEvents(events);
      const firstPass = stringify.mock.calls.length;
      expect(firstPass).toBeGreaterThan(0);
      groupEvents(events);
      groupEvents([...events, agent('n')]);
      expect(stringify.mock.calls.length).toBe(firstPass);
    } finally {
      stringify.mockRestore();
    }
  });

  it('still tells apart answers of equal length that differ only past their opening', () => {
    const answer = (last: string) => ({ text: `${'same opening '.repeat(40)}${last}` });
    const out = groupEvents([
      tool('a', { title: 'read', rawInput: { slug: 'x' }, rawOutput: answer('A') }),
      tool('b', { title: 'read', rawInput: { slug: 'x' }, rawOutput: answer('B') }),
      tool('c', { title: 'read', rawInput: { slug: 'x' }, rawOutput: answer('A') }),
    ]);
    expect(out[0].kind === 'toolRun' && out[0].rows.map((row) => row.repeat)).toEqual([1, 1, 1]);
  });
});

describe('groupEvents — writes applied without review count on one line', () => {
  const applied = (id: string): AcpEvent => ({ kind: 'notice', id, text: 'applied-without-review', detail: `organization/${id}.md` });
  const write = (id: string): AcpEvent => tool(id, { toolKind: 'edit', title: `Write ${id}` });

  it('folds notices with only tool calls between them into one line, the calls into one run above it', () => {
    const out = groupEvents([user('u'), write('w1'), applied('n1'), write('w2'), applied('n2'), write('w3'), applied('n3'), agent('m')]);
    expect(out.map((item) => item.kind)).toEqual(['event', 'toolRun', 'appliedRun', 'event']);
    expect(out[1].kind === 'toolRun' && out[1].count).toBe(3);
    expect(out[2].kind === 'appliedRun' && out[2].events.map((event) => event.id)).toEqual(['n1', 'n2', 'n3']);
  });

  it('keeps a single notice as its own line, where it stood', () => {
    expect(kinds([user('u'), write('w1'), applied('n1'), write('w2'), agent('m')])).toEqual(['event', 'toolRun', 'event', 'toolRun', 'event']);
  });

  it('starts a new line after anything but a tool call, so an answer between writes splits them', () => {
    const out = groupEvents([write('w1'), applied('n1'), write('w2'), applied('n2'), agent('m'), write('w3'), applied('n3'), write('w4'), applied('n4')]);
    expect(out.filter((item) => item.kind === 'appliedRun').map((item) => item.kind === 'appliedRun' && item.events.length)).toEqual([2, 2]);
  });
});

describe('groupEvents — one wiki page is one row', () => {
  const FOLDER = '/work/refunds';
  const onPage = (id: string, title: string, page: string, status = 'completed'): AcpEvent =>
    tool(id, { title, toolKind: 'edit', status, rawInput: { file_path: `${FOLDER}/wiki/${page}.md` } });
  const unasked = (id: string, detail: string, text: 'auto-allowed' | 'applied-without-review' = 'auto-allowed'): AcpEvent => ({ kind: 'notice', id, text, detail });
  const rowsOf = (events: readonly AcpEvent[]) =>
    groupEvents(events, FOLDER).flatMap((item) => (item.kind === 'toolRun' ? item.rows : []));

  it('draws the write once, and the notice about it not at all', () => {
    const out = groupEvents([user('u'), onPage('w', 'Write', 'a'), unasked('n', 'wiki/a.md'), agent('m')], FOLDER);
    expect(out.map((item) => item.kind)).toEqual(['event', 'toolRun', 'event']);
  });

  it('knows its page by the bare name an unasked write carries on another screen', () => {
    const out = groupEvents([user('u'), onPage('w', 'Write', 'a'), unasked('n', 'a.md', 'applied-without-review'), agent('m')], FOLDER);
    expect(out.map((item) => item.kind)).toEqual(['event', 'toolRun', 'event']);
  });

  it('keeps a notice about anything that has no row of its own', () => {
    expect(groupEvents([user('u'), onPage('w', 'Write', 'a'), unasked('n', 'wiki/b.md')], FOLDER).at(-1)?.kind).toBe('event');
    expect(groupEvents([user('u'), tool('w', { toolKind: 'edit', title: 'Edit' }), unasked('n', 'refund.md', 'applied-without-review')], FOLDER).at(-1)?.kind).toBe('event');
  });

  it('carries a page changed right after it was written on the first row, standing as the last write does', () => {
    const rows = rowsOf([user('u'), onPage('w', 'Write', 'a'), unasked('n1', 'wiki/a.md'), thought('t'), onPage('e', 'Edit', 'a', 'in_progress'), unasked('n2', 'wiki/a.md')]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 'w', step: { act: 'write' }, event: { id: 'e', status: 'in_progress' } });
  });

  it('keeps a write that failed, and another page, on rows of their own', () => {
    const rows = rowsOf([onPage('a1', 'Edit', 'a', 'failed'), onPage('a2', 'Write', 'a'), onPage('b', 'Write', 'b')]);
    expect(rows.map((row) => row.id)).toEqual(['a1', 'a2', 'b']);
  });

  it("names the page of Codex's nameless edit from the notice that let it through", () => {
    const rows = rowsOf([user('u'), tool('c', { title: 'Editing files', toolKind: 'edit' }), unasked('n', 'wiki/a.md')]);
    expect(rows[0]?.step).toEqual({ act: 'change', object: 'page', path: 'wiki/a.md' });
  });

  it("says the wiki's rule once per request, over the first page it let through", () => {
    const rows = rowsOf([
      user('u1'), onPage('a', 'Write', 'a'), unasked('n1', 'wiki/a.md'), onPage('b', 'Write', 'b'), unasked('n2', 'wiki/b.md'),
      user('u2'), onPage('c', 'Edit', 'c'), unasked('n3', 'wiki/c.md'),
    ]);
    expect(rows.map((row) => row.showsRule)).toEqual([true, false, true]);
  });

  it('does not say the rule where the person allowed the page, or another rule let it through', () => {
    expect(rowsOf([user('u'), onPage('a', 'Write', 'a')])[0]?.showsRule).toBe(false);
    expect(rowsOf([user('u'), onPage('a', 'Write', 'a'), unasked('n', 'a.md', 'applied-without-review')])[0]?.showsRule).toBe(false);
  });
});
