import { describe, expect, it } from 'vitest';

import { axisLabels, boardStep, closestKind, evidenceSessions, improveBoard, proposalFacts, RAISE_BAR } from './improve-board';
import { BIG_OUTPUT_PROPOSAL, improveStateFixture, keptFixture } from './improve-state.fixture';

const groupsOf = (board: ReturnType<typeof improveBoard>) => board.groups.map((group) => [group.id, group.rows.map((row) => row.kind)]);

describe('improveBoard', () => {
  it('lists all seven kinds to measure before the first check', () => {
    const board = improveBoard(improveStateFixture({ status: { kind: 'never', done: 0, total: 0, checkedAtMs: null } }));
    expect(board.groups).toHaveLength(1);
    expect(board.groups[0]!.id).toBe('before');
    expect(board.groups[0]!.rows).toHaveLength(7);
  });

  it('ranks proposals, keeps kept changes apart, and sorts the rest by share, naming the group past the bar Not proposed', () => {
    const board = improveBoard(
      improveStateFixture({
        proposals: [BIG_OUTPUT_PROPOSAL],
        kept: [keptFixture()],
        measured: [
          { kind: 'overlap', share: 0.004, unit: 'minutes' },
          { kind: 'longCall', share: 0.012, unit: 'minutes' },
          { kind: 'longSession', share: 0.03, unit: 'tokens' },
        ],
        read: { ...improveStateFixture().read, dismissed: [{ kind: 'waitTurns', mode: 'never', atMs: 0, bar: null }] },
      }),
    );
    expect(groupsOf(board)).toEqual([
      ['proposals', ['bigOutput']],
      ['kept', ['wideSubagent']],
      // longSession measures past the bar but is not proposed; waitTurns was dismissed: no row.
      ['notProposed', ['longSession', 'longCall', 'overlap', 'repeatCommand']],
    ]);
    expect(board.scaleMax).toBeCloseTo(0.1, 10);
  });

  it('keeps a habit measured past the bar but never raised as a row, and the group under the bar Below the bar', () => {
    const measured = [
      { kind: 'longSession', share: 0.1, unit: 'tokens' },
      { kind: 'longCall', share: 0.012, unit: 'minutes' },
    ] as const;
    const past = improveBoard(improveStateFixture({ proposals: [], kept: [], measured: [...measured] }));
    expect(past.groups.map((group) => group.id)).toEqual(['notProposed']);
    expect(past.groups[0]!.rows.map((row) => row.kind).slice(0, 2)).toEqual(['longSession', 'longCall']);
    expect(past.groups[0]!.rows).toHaveLength(7);
    const under = improveBoard(improveStateFixture({ proposals: [], kept: [], measured: [measured[1]] }));
    expect(under.groups.map((group) => group.id)).toEqual(['below']);
  });
});

describe('axisLabels', () => {
  it('marks the bar, the quarter and half where they fit, and the end otherwise', () => {
    expect(axisLabels(0.6)).toEqual([{ at: RAISE_BAR, bar: true }, { at: 0.25, bar: false }, { at: 0.5, bar: false }]);
    expect(axisLabels(0.1)).toEqual([{ at: RAISE_BAR, bar: true }, { at: 0.1, bar: false }]);
  });
});

describe('proposalFacts', () => {
  it('maps each kind to its three finding fields and drops one Rust left empty', () => {
    expect(proposalFacts('wideSubagent', { ...BIG_OUTPUT_PROPOSAL.problem, count: 104, calls: 660, contextTokens: 370_000 }).map((fact) => fact.key)).toEqual(['count', 'calls', 'contextTokens']);
    expect(proposalFacts('bigOutput', BIG_OUTPUT_PROPOSAL.problem).map((fact) => [fact.key, fact.value])).toEqual([
      ['count', 22],
      ['sessions', 6],
      ['sizeChars', 48_210],
    ]);
    expect(proposalFacts('overlap', { ...BIG_OUTPUT_PROPOSAL.problem, minutes: null }).map((fact) => fact.key)).toEqual(['sessions']);
  });
});

describe('evidenceSessions', () => {
  const rows = ['a1', 'a1', 'b2'].map((session8) => ({ ...BIG_OUTPUT_PROPOSAL.evidence[0]!, session8 }));

  it('counts the listed sessions against every one the finding counted', () => {
    expect(evidenceSessions({ ...BIG_OUTPUT_PROPOSAL, evidence: rows })).toEqual({ count: 2, total: 6 });
    expect(evidenceSessions({ ...BIG_OUTPUT_PROPOSAL, kind: 'longSession', evidence: rows, problem: { ...BIG_OUTPUT_PROPOSAL.problem, count: 4, sessions: null } })).toEqual({ count: 2, total: 4 });
  });

  it('never claims fewer sessions than it lists when the total is missing', () => {
    expect(evidenceSessions({ ...BIG_OUTPUT_PROPOSAL, evidence: rows, problem: { ...BIG_OUTPUT_PROPOSAL.problem, sessions: null } })).toEqual({ count: 2, total: 2 });
  });
});

describe('closestKind', () => {
  it('names the kind measured closest to the bar, or none without shares', () => {
    expect(closestKind(improveStateFixture({ proposals: [], measured: [{ kind: 'overlap', share: 0.004, unit: 'minutes' }, { kind: 'longSession', share: 0.018, unit: 'tokens' }] }))).toEqual({ kind: 'longSession', share: 0.018 });
    expect(closestKind(improveStateFixture())).toBeNull();
  });

  it('names the closest kind under the bar, never one past it or a kept one', () => {
    const state = improveStateFixture({
      proposals: [],
      kept: [keptFixture()],
      measured: [
        { kind: 'longSession', share: 0.1, unit: 'tokens' },
        { kind: 'wideSubagent', share: 0.015, unit: 'tokens' },
        { kind: 'longCall', share: 0.012, unit: 'minutes' },
      ],
    });
    expect(closestKind(state)).toEqual({ kind: 'longCall', share: 0.012 });
  });
});

describe('boardStep', () => {
  it.each([
    ['ArrowDown', 1, 2],
    ['ArrowDown', 3, 3],
    ['ArrowUp', 0, 0],
    ['Home', 2, 0],
    ['End', 0, 3],
    ['Enter', 1, null],
  ] as const)('moves %s from %i to %s among four options', (key, from, to) => {
    expect(boardStep(key, from, 4)).toBe(to);
  });
});
