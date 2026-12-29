import { describe, expect, it } from 'vitest';

import { sessionOf } from '../../model/monitor.fixture';
import { coresBarOf, memoryBarOf, type ResourceBarRead } from './resource-bars';
import { holds, sampleOf } from './resources.fixture';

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
