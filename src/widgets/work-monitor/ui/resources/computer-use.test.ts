import { expect, it } from 'vitest';

import type { OutsideProgram } from '@/shared/lib/work-status/tauri-work-status';

import { sessionOf } from '../../model/monitor.fixture';
import { factsOf, programKey, shareOf, sumOf, toldSample, usesOf, type Facts } from './computer-use';
import { GB, holds, sampleOf } from './resources.fixture';

const one = sessionOf(1);
const program = (name: string, gb: number, cpuCores: number | null): OutsideProgram => ({ name, app: null, plain: null, count: 1, memoryBytes: gb * GB, cpuCores });
const agent = (folder: string, gb: number, cpuCores: number) => ({ tool: 'codex' as const, folder: [folder], load: { memoryBytes: gb * GB, cpuCores, commands: [], groups: [] } });
const rest = { programs: 4, count: 60, cpuCores: 0.2, memoryBytes: 2 * GB };
const sample = sampleOf({ sessions: { 301: holds(0.5, 2) }, outsidePrograms: { programs: [program('Sample A', 3, 0.4), program('Sample B', 1, 0.2)], rest, agents: [agent('shop', 1, 0.3)] } });

const allOf = (facts: Facts) => sumOf([...facts.sessions, ...facts.agents, ...(facts.programs ?? []), ...(facts.rest ? [facts.rest] : []), { uses: facts.system }].map(({ uses }) => uses), facts);

it('has rows that together are the figure of the computer, whatever each was counted as', () => {
  const crowded = { ...sample, sessions: { 301: holds(5, 20) } };
  for (const read of [sample, crowded, { ...sample, outsidePrograms: null }]) {
    const all = allOf(factsOf(read, [one])!);
    expect(all.cores).toBeCloseTo(2);
    expect(all.gb).toBeCloseTo(10);
  }
  expect(factsOf(crowded, [one])!.system).toMatchObject({ cores: 0, gb: 0 });
});

it('leaves unread cores unread, for a row as for a sum of rows', () => {
  const read = sampleOf({ sessions: { 301: holds(null, 1) }, outsidePrograms: { programs: [program('Sample A', 1, null)], rest: null, agents: [] } });
  const facts = factsOf(read, [one, sessionOf(2)])!;
  expect(facts.sessions.map(({ uses }) => uses)).toMatchObject([{ cores: null, coresShare: null, gb: 1 }, null]);
  expect(sumOf([facts.programs![0]!.uses], facts)).toMatchObject({ cores: null, gb: 1 });
  expect(factsOf({ ...read, mac: null }, [one])).toBeNull();
});

it('takes the same share of this computer as equal for cores as for memory', () => {
  const mac = sample.mac!;
  expect(shareOf(usesOf({ cpuCores: 4, memoryBytes: 0 }, mac))).toBe(shareOf(usesOf({ cpuCores: 0, memoryBytes: 8 * GB }, mac)));
});

it('keeps an app and a program of one name apart', () => {
  expect(new Set([{ ...program('zsh', 0, 0), app: 'zsh' }, program('zsh', 0, 0)].map(programKey)).size).toBe(2);
});

it('says what the foot of the window says with nobody named, and nothing where it says nothing', () => {
  const told = { cpuPercent: 50, cpuCores: 9, coreCount: 18, memoryPercent: 44, memoryUsedGb: 28, memoryTotalGb: 64, memoryUsedBytes: 28 * GB, memoryTotalBytes: 64 * GB, isMemoryShort: false, ports: null };
  expect(factsOf(toldSample(told)!, [])).toMatchObject({ sessions: [], programs: null, system: { cores: 9, gb: 28 } });
  expect(toldSample('reading')).toBeNull();
});
