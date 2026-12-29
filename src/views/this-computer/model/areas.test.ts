import { expect, it } from 'vitest';

import { sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';
import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';

import { areasOf } from './areas';

const GB = 1024 ** 3;
const group = (tool: 'agent' | 'node' | 'rust', cpuCores: number, gb: number) => ({ tool, count: 1, cpuCores, memoryBytes: gb * GB });
const programs = Array.from({ length: 30 }, (_, index) => ({ name: `program-${index}`, count: 1, cpuCores: 0, memoryBytes: (30 - index) * 0.1 * GB }));
const session = sessionOf(1);
const step = (startedAtMs: number, command: string) => ({
  step: { tool: 'Bash', line: { words: [command], description: null, scriptLines: null, full: null, kind: null }, startedAtMs, endedAtMs: null, failed: false },
  kind: null, running: true,
});
const busy = { ...session, agent: { ...session.agent, background: [step(20, 'later'), step(10, 'first')] } };
const read = (agents: number): LoadRead => ({
  status: 'read', ports: null, weights: [],
  mac: { cpuCores: 4, coreCount: 18, memoryUsedBytes: 60 * GB, memoryTotalBytes: 64 * GB, pressure: 'normal', gpuPercent: null, loadAverage1: null },
  sessions: { [session.agent.pid!]: { cpuCores: 3, memoryBytes: GB, groups: [group('agent', 0.1, 0.2), group('rust', 2, 0.5), group('node', 0.9, 0.3)] } },
  outsidePrograms: {
    programs: programs.map((program) => ({ ...program, app: null, plain: null })), rest: null,
    agents: [
      ...Array.from({ length: agents }, () => ({ tool: 'codex' as const, folder: ['shop'], load: { cpuCores: 1, memoryBytes: GB, groups: [] } })),
      ...Array.from({ length: 3 }, () => ({ tool: 'codex' as const, folder: ['quiet'], load: { cpuCores: 0, memoryBytes: 0, groups: [] } })),
    ],
  },
});

it('gives a session its two largest kinds, its commands the oldest first, and one row for agents at rest', () => {
  const areas = areasOf(read(1), [busy], null);
  expect(areas.sessions[0]!.kinds.map(({ tool }) => tool)).toEqual(['rust', 'node']);
  expect(areas.commands.map(({ step: { line } }) => line.words[0])).toEqual(['first', 'later']);
  expect(areas.elsewhere).toMatchObject({ busy: [{ folder: ['shop'] }], resting: 3 });
});

it('names as many programs as make their list as long as the lists beside it, and never fewer than five', () => {
  // Sessions 1 + 1 + 2, commands 1 + 2, other folders 1 + 5 + 1: fourteen rows, three of them the head, the rest and macOS.
  expect(areasOf(read(5), [busy], null).programs.named).toHaveLength(11);
  expect(areasOf(read(0), [], null).programs.named).toHaveLength(5);
});
