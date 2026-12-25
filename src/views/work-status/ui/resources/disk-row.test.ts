import { describe, expect, it } from 'vitest';

import { buildOutputAnswers } from '@/tests/helpers/build-output-answers';

import { clearableGb, diskFiguresOf, diskRowOf, gainedGb, offersRule } from './disk-row';

const GB = 1_000_000_000;
const answers = buildOutputAnswers();
type State = Exclude<keyof typeof answers, 'onAnotherSystem'>;

/** What the block draws: the line, its size, the note and the button. */
function drawn(state: State, canCleanUp = false) {
  const { line, note, button } = diskRowOf(answers[state], canCleanUp);
  const act = button && [button.kind, ...('step' in button ? [button.step] : []), ...('sizeGb' in button ? [button.sizeGb] : [])].join(' ');
  return ['sizeGb' in line ? `${line.key} ${line.sizeGb}` : line.key, note, act];
}

describe('the line, the note and the button', () => {
  it.each([
    ['measuring', ['measuring', 'slower', 'clear incremental']],
    ['somethingToClear', ['line 80', 'slower', 'clear incremental']],
    ['measuringAgain', ['line 80', 'slower', 'clear incremental']],
    ['clearing', ['clearing', 'slower', 'stop']],
    ['clearingAll', ['clearing', 'startsOver', 'stop']],
    ['stopping', ['clearing', 'slower', 'stop']],
    ['awaitingSpace', ['clearing', 'slower', null]],
    ['endedAndMeasuring', ['result 78', 'stays', null]],
    ['endedWithMore', ['resultShort 78', 'startsOver', 'clearMore whole-profile 45']],
    ['endedWithNothingMore', ['result 44', 'stays', null]],
    ['freeSpaceDidNotGrow', ['noGain', 'startsOver', 'clearMore whole-profile 45']],
    ['failed', ['failed', 'slower', 'clear incremental']],
    ['nothingToClear', ['nothing', 'inUse', null]],
    ['noOutput', ['none', null, null]],
    ['ruleChecked', ['ruleChecked', 'ruled', null]],
    ['ruleCleared', ['ruleResult 44', 'ruled', null]],
    ['ruleClearing', ['clearing', 'slower', null]],
    ['ruleMissed', ['ruleMissed', 'stays', null]],
    ['ruleRunsOut', ['nothing', 'inUse', null]],
    ['ruleFailed', ['failed', 'stays', null]],
    ['ruleGainedNothing', ['noGain', 'stays', null]],
  ] satisfies [State, unknown[]][])('of %s', (state, expected) => {
    expect(drawn(state)).toEqual(expected);
  });

  it('offer merged worktrees once nothing is left to clear, and only then', () => {
    expect(drawn('nothingToClear', true)).toEqual(['nothing', 'inUseMerged', 'cleanUp']);
    expect(drawn('somethingToClear', true)).toEqual(drawn('somethingToClear'));
  });

  it('offer merged worktrees under a rule only once it has nothing left', () => {
    expect(drawn('ruleRunsOut', true)).toEqual(['nothing', 'inUseMerged', 'cleanUp']);
    expect(drawn('ruleChecked', true)).toEqual(drawn('ruleChecked'));
  });

  it('credit the rule with its own clears alone', () => {
    const { ruleCleared } = answers;
    const pressed = { ...ruleCleared, lastClear: { ...ruleCleared.lastClear!, isByRule: false } };
    expect(diskRowOf(pressed, false).line.key).toBe('ruleChecked');
  });

  it('say that the disk was not checked before what an older check found', () => {
    const { ruleMissed, ruleRunsOut } = answers;
    const old = { ...ruleRunsOut, rule: { ...ruleRunsOut.rule!, checkedAt: ruleMissed.rule!.checkedAt } };
    expect(diskRowOf(old, false).line.key).toBe('ruleMissed');
    const nineMinutes = Date.parse(answers.ruleChecked.rule!.checkedAt!) + 9 * 60_000;
    expect(diskRowOf(answers.ruleChecked, false, nineMinutes).line.key).toBe('ruleChecked');
  });

  it('are amber by the rule where one is on, and by a tenth of the disk where none is', () => {
    const tone = (disk: Parameters<typeof diskFiguresOf>[0]) => diskFiguresOf(disk).tone;
    expect(tone(answers.ruleRunsOut)).toBe('low');
    expect(tone({ ...answers.ruleChecked, freeBytes: 90 * GB })).toBe('plain');
    expect(tone({ ...answers.ruleGainedNothing, freeBytes: 90 * GB })).toBe('low');
    expect(tone({ ...answers.somethingToClear, freeBytes: 90 * GB })).toBe('low');
  });

  it('leave the rule out where there is nothing it could clear, unless it is on', () => {
    const row = (state: State) => offersRule(answers[state], diskRowOf(answers[state], false));
    expect([row('noOutput'), row('somethingToClear'), row('ruleChecked')]).toEqual([false, true, true]);
    expect(offersRule({ ...answers.somethingToClear, rule: null }, diskRowOf(answers.somethingToClear, false))).toBe(false);
  });

  it('offer step two before any press where step one gives nothing, with what it costs', () => {
    const disk = { ...answers.somethingToClear, figure: { ...answers.somethingToClear.figure!, incrementalBytes: 0 } };
    expect(diskRowOf(disk, false)).toMatchObject({ line: { key: 'line', sizeGb: 150 }, note: 'startsOver', button: { kind: 'clear', step: 'whole-profile' } });
  });

  it('tell what went when a clear is stopped, and offer the rest of the same step', () => {
    const disk = { ...answers.somethingToClear, lastClear: { endedAt: '2026-12-25T00:00:00Z', ending: { kind: 'cleared' as const, gainedBytes: 12 * GB }, isByRule: false } };
    expect(diskRowOf(disk, false)).toMatchObject({ line: { key: 'resultShort', sizeGb: 12 }, note: 'slower', button: { kind: 'clearMore', step: 'incremental', sizeGb: 80 } });
  });

  it('offer step one again after a clear that freed nothing, while it still gives something', () => {
    const disk = { ...answers.freeSpaceDidNotGrow, figure: answers.somethingToClear.figure };
    expect(diskRowOf(disk, false)).toMatchObject({ note: 'noGain', button: { kind: 'clear', step: 'incremental', isPrimary: false } });
  });

  it('say that something could not be deleted where that kept the space from growing, and else what came back', () => {
    const after = (gainedBytes: number) => diskRowOf({ ...answers.somethingToClear, lastClear: { endedAt: '2026-12-25T00:00:00Z', ending: { kind: 'cleared-in-part' as const, gainedBytes }, isByRule: false } }, false);
    expect(after(0.03 * GB)).toEqual({ line: { key: 'partly' }, note: 'slower', button: { kind: 'clear', step: 'incremental', isPrimary: false } });
    expect(after(12 * GB)).toMatchObject({ line: { key: 'resultShort', sizeGb: 12 }, button: { kind: 'clearMore' } });
  });

  it('go back to the figure after a clear that found nothing', () => {
    const disk = { ...answers.nothingToClear, lastClear: { endedAt: '2026-12-25T00:00:00Z', ending: { kind: 'nothing-to-clear' as const }, isByRule: false } };
    expect(diskRowOf(disk, false).line.key).toBe('nothing');
  });
});

it('counts the disk as macOS does, with the digits System Settings shows before the point', () => {
  const disk = { ...answers.somethingToClear, diskBytes: 994_610_155_520, freeBytes: 306_200_000_000 };
  expect(diskFiguresOf(disk)).toMatchObject({ totalGb: 994, freeGb: 306 });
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
      const { button } = diskRowOf(low(state), false);
      return button?.kind === 'clear' && button.isPrimary;
    };
    expect((['measuring', 'somethingToClear', 'failed', 'freeSpaceDidNotGrow', 'endedWithMore', 'clearing'] as const).map(isPrimary)).toEqual([true, true, true, false, false, false]);
  });
});

it('rounds what a press gives down, to 5 GB above 20, and what it gave to a tenth under 1', () => {
  expect([0.9, 1.9, 20.9, 21, 24.9, 25, 153.7].map(gb => clearableGb(gb * GB))).toEqual([0, 1, 20, 20, 20, 25, 150]);
  expect([0.04, 0.46, 1.9, 58.9].map(gb => gainedGb(gb * GB))).toEqual([0, 0.4, 1, 58]);
});
