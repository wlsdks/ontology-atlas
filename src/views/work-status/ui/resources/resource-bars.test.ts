import { describe, expect, it } from 'vitest';

import { sessionOf } from '../../model/monitor-fixture';
import { coresBarOf, freeLabelFits, memoryBarOf, partLabelOf, rulerOf, underTileLefts, type ResourceBarRead } from './resource-bars';
import { holds, sampleOf } from './resources-fixture';

const [one, two] = [sessionOf(1), sessionOf(2)];
const sumOf = (bar: ResourceBarRead | null) => bar!.parts.reduce((sum, part) => sum + part.amount, 0);
const numbersOf = (bar: ResourceBarRead | null) => bar!.parts.map(part => part.session?.number ?? 'outside');

describe('a bar', () => {
  it('sums to the figure of the computer, what no session holds last', () => {
    const sample = sampleOf({ sessions: { 301: holds(0.5, 3), 302: holds(1, 2) } });
    expect(numbersOf(coresBarOf(sample, [one, two]))).toEqual([1, 2, 'outside']);
    expect(sumOf(coresBarOf(sample, [one, two]))).toBeCloseTo(2);
    expect(sumOf(memoryBarOf(sample, [one, two]))).toBeCloseTo(10);
  });

  it('never passes the figure of the computer when the sessions together do', () => {
    const sample = sampleOf({ sessions: { 301: holds(1.5, 7), 302: holds(1.5, 7) } });
    expect(coresBarOf(sample, [one, two])!.parts.map(part => part.amount)).toEqual([1.5, 0.5]);
    expect(sumOf(memoryBarOf(sample, [one, two]))).toBeCloseTo(10);
  });

  it('leaves out a session that was not read, and waits for the first cores figure', () => {
    const sample = sampleOf({ sessions: { 302: holds(1, 2) } });
    expect(numbersOf(coresBarOf(sample, [one, two]))).toEqual([2, 'outside']);
    expect(coresBarOf(sampleOf({ mac: { ...sample.mac!, cpuCores: null } }), [one])).toBeNull();
    expect(memoryBarOf(sampleOf({ mac: null }), [one])).toBeNull();
  });
});

describe('what a slice says of itself', () => {
  const part = { session: one, from: 0, amount: 6.8 };
  it.each([
    [1, 'm', 'none'], [20, 'm', 'under'], [30, 'm', 'tile'], [60, 'm', 'stacked'], [170, 'm', 'full'],
    [20, 's', 'under'], [30, 's', 'tile'], [170, 's', 'beside'],
  ] as const)('%i px at %s reads %s', (width, size, label) => expect(partLabelOf(part, width, size)).toBe(label));

  it('leaves a narrow slice outside sessions without words', () => {
    expect(partLabelOf({ ...part, session: null }, 139, 'm')).toBe('none');
    expect(partLabelOf({ ...part, session: null }, 140, 's')).toBe('beside');
  });
});

it('keeps the tiles below a bar apart', () => {
  expect(underTileLefts([5, 9, 200])).toEqual([-2, 18, 192]);
});

describe('the ruler', () => {
  it('ticks once a unit, and less often where ticks would touch', () => {
    expect(rulerOf(8, 4, 800).map(tick => tick.at)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(rulerOf(8, 4, 800).filter(tick => tick.strong).map(tick => tick.at)).toEqual([4]);
    expect(rulerOf(128, 8, 400).map(tick => tick.at).slice(0, 3)).toEqual([2, 4, 6]);
    expect(rulerOf(8, 4, 0)).toEqual([]);
  });
});

it('names what is free only where the words fit', () => {
  expect(freeLabelFits(100, '3.6', 'm')).toBe(false);
  expect(freeLabelFits(120, '3.6', 'm')).toBe(true);
});
