import { describe, expect, it } from 'vitest';

import { buildOutputAnswers } from '@/tests/helpers/build-output-answers';

import { clearableGb, diskFiguresOf, diskRowOf, gainedGb } from './disk-row';
import { GB } from './resources.fixture';

const answers = buildOutputAnswers();
type State = Exclude<keyof typeof answers, 'onAnotherSystem'>;

/** What the block draws: the line, its size, the note and the button. */
function drawn(state: State, canCleanUp = false) {
  const { line, note, button } = diskRowOf(answers[state], null, canCleanUp);
  const act = button && [button.kind, ...('step' in button ? [button.step] : []), ...('sizeGb' in button ? [button.sizeGb] : [])].join(' ');
  return ['sizeGb' in line ? `${line.key} ${line.sizeGb}` : line.key, note, act];
}

describe('the line, the note and the button', () => {
  it.each([
    ['measuring', ['measuring', 'slower', 'clear incremental']],
    ['somethingToClear', ['line 75', 'slower', 'clear incremental']],
    ['measuringAgain', ['line 75', 'slower', 'clear incremental']],
    ['clearing', ['clearing', 'slower', 'stop']],
    ['stopping', ['clearing', 'slower', 'stop']],
    ['awaitingSpace', ['clearing', 'slower', null]],
    ['endedAndMeasuring', ['result 73', 'stays', null]],
    ['endedWithMore', ['resultShort 73', 'startsOver', 'clearMore whole-profile 40']],
    ['endedWithNothingMore', ['result 41', 'stays', null]],
    ['freeSpaceDidNotGrow', ['noGain', 'startsOver', 'clearMore whole-profile 40']],
    ['failed', ['failed', 'slower', 'clear incremental']],
    ['nothingToClear', ['nothing', 'inUse', null]],
    ['noOutput', ['none', null, null]],
  ] satisfies [State, unknown[]][])('of %s', (state, expected) => {
    expect(drawn(state)).toEqual(expected);
  });

  it('offer merged worktrees once nothing is left to clear, and only then', () => {
    expect(drawn('nothingToClear', true)).toEqual(['nothing', 'inUseMerged', 'cleanUp']);
    expect(drawn('somethingToClear', true)).toEqual(drawn('somethingToClear'));
  });

  it('offer step two before any press where step one gives nothing, with what it costs', () => {
    const disk = { ...answers.somethingToClear, figure: { ...answers.somethingToClear.figure!, incrementalBytes: 0 } };
    expect(diskRowOf(disk, null, false)).toMatchObject({ line: { key: 'line', sizeGb: 140 }, note: 'startsOver', button: { kind: 'clear', step: 'whole-profile' } });
  });

  it('tell what went when a clear is stopped, and offer the rest of the same step', () => {
    const disk = { ...answers.somethingToClear, lastClear: { endedAt: '2026-12-25T00:00:00Z', ending: { kind: 'cleared' as const, gainedBytes: 12 * GB } } };
    expect(diskRowOf(disk, null, false)).toMatchObject({ line: { key: 'resultShort', sizeGb: 12 }, note: 'slower', button: { kind: 'clearMore', step: 'incremental', sizeGb: 75 } });
  });

  it('offer step one again after a clear that freed nothing, while it still gives something', () => {
    const disk = { ...answers.freeSpaceDidNotGrow, figure: answers.somethingToClear.figure };
    expect(diskRowOf(disk, null, false)).toMatchObject({ note: 'noGain', button: { kind: 'clear', step: 'incremental', isPrimary: false } });
  });

  it('say that the next build starts over while step two runs', () => {
    expect(diskRowOf(answers.clearing, 'whole-profile', false).note).toBe('startsOver');
  });

  it('go back to the figure after a clear that found nothing', () => {
    const disk = { ...answers.nothingToClear, lastClear: { endedAt: '2026-12-25T00:00:00Z', ending: { kind: 'nothing-to-clear' as const } } };
    expect(diskRowOf(disk, null, false).line.key).toBe('nothing');
  });
});

describe('under a tenth of the disk free', () => {
  const low = (state: State) => ({ ...answers[state], figure: state === 'freeSpaceDidNotGrow' ? answers.somethingToClear.figure : answers[state].figure, diskBytes: 926 * GB, freeBytes: 61 * GB });

  it('the figure is amber, and red under 5 GB', () => {
    expect(diskFiguresOf(low('somethingToClear'))).toMatchObject({ totalGb: 926, freeGb: 61, tone: 'low' });
    expect(diskFiguresOf({ ...low('somethingToClear'), freeBytes: 4.9 * GB }).tone).toBe('full');
    expect(diskFiguresOf({ ...low('somethingToClear'), freeBytes: 93 * GB }).tone).toBe('plain');
  });

  it('Clear is the primary button, but not after a clear that freed nothing', () => {
    const isPrimary = (state: State) => {
      const { button } = diskRowOf(low(state), null, false);
      return button?.kind === 'clear' && button.isPrimary;
    };
    expect((['measuring', 'somethingToClear', 'failed', 'freeSpaceDidNotGrow', 'endedWithMore', 'clearing'] as const).map(isPrimary)).toEqual([true, true, true, false, false, false]);
  });
});

it('rounds what a press gives down, to 5 GB above 20, and what it gave to a tenth under 1', () => {
  expect([0.9, 1.9, 20.9, 21, 24.9, 25, 153.7].map(gb => clearableGb(gb * GB))).toEqual([0, 1, 20, 20, 20, 25, 150]);
  expect([0.04, 0.46, 1.9, 58.9].map(gb => gainedGb(gb * GB))).toEqual([0, 0.4, 1, 58]);
});
