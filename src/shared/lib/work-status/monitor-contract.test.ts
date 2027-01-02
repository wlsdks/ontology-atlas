import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type { LoadRead, StepTrailRead } from './tauri-work-status';

/** The answers `contract_samples.rs` of each crate compares with its Rust structs. */
const sample = (crate: 'computer-load' | 'session-reading', name: string): unknown =>
  JSON.parse(readFileSync(path.join(process.cwd(), 'src-tauri/crates', crate, 'src/contract_samples', `${name}.json`), 'utf8'));

const NOW_MS = 1_766_400_000_000;
const MIB = 1024 ** 2;
const GIB = 1024 ** 3;

const TRAIL: StepTrailRead = {
  serial: 12,
  whole: false,
  hands: [
    {
      pid: 301,
      subagent: null,
      knownSinceMs: NOW_MS - 900_000,
      firstSeq: -1,
      steps: [
        {
          seq: -1,
          tool: 'Read',
          line: { words: ['src/export/rows.ts'], description: null, scriptLines: null, kind: null },
          startedAtMs: NOW_MS - 600_000,
          endedAtMs: NOW_MS - 599_000,
          failed: false, behind: null, endIsProof: false,
        },
        {
          seq: 0,
          tool: 'Edit',
          line: { words: ['src/export/csv.ts'], description: null, scriptLines: null, kind: null },
          startedAtMs: NOW_MS - 120_000,
          endedAtMs: NOW_MS - 119_000,
          failed: false, behind: null, endIsProof: false,
        },
        {
          seq: 1,
          tool: 'Bash',
          line: { words: ['pnpm', 'vitest', 'run', 'src/export'], description: 'Run the export tests', scriptLines: null, kind: 'test' },
          startedAtMs: NOW_MS - 45_000,
          endedAtMs: NOW_MS - 44_000,
          failed: false, behind: { end: 'completed', endedAtMs: NOW_MS - 5_000 }, endIsProof: true,
        },
      ],
    },
    {
      pid: 301,
      subagent: 1,
      knownSinceMs: NOW_MS - 300_000,
      firstSeq: 0,
      steps: [
        {
          seq: 0,
          tool: 'Bash',
          line: { words: ['python3'], description: null, scriptLines: 12, kind: null },
          startedAtMs: NOW_MS - 90_000,
          endedAtMs: NOW_MS - 80_000,
          failed: true, behind: null, endIsProof: false,
        },
      ],
    },
  ],
  gone: [{ pid: 301, subagent: 2 }],
};

const LOAD: LoadRead = {
  status: 'read',
  sessions: {
    301: { memoryBytes: 3 * GIB, cpuCores: 2.25, commands: [{ startedAtMs: NOW_MS - 90_000, memoryBytes: GIB, cpuCores: 1.75, turn: { waitedFromMs: NOW_MS - 89_000, cameAtMs: NOW_MS - 30_000 } }], groups: [{ tool: 'node', count: 4, memoryBytes: 3 * GIB, cpuCores: 2.25 }], stepCpuCores: 1.75 },
  },
  mac: {
    memoryUsedBytes: 24 * GIB, memoryTotalBytes: 32 * GIB, pressure: 'normal', cpuCores: 4.5, coreCount: 12, gpuPercent: 12, loadAverage1: 5.25,
  },
  ports: [
    { ports: [3000], holder: { kind: 'session', pid: 301 }, isServer: true, isAirplay: false, tool: 'node', name: null, app: null, script: 'vite.js', folder: ['feat-export-csv', 'web'], worktreeId: 'feat-export-csv', startedAt: NOW_MS / 1000 - 2_460, memoryBytes: 512 * MIB, stopPid: 311 },
    { ports: [5432, 5433], holder: { kind: 'outside' }, isServer: false, isAirplay: false, tool: 'other', name: 'Sample Database', app: 'org.example.database', script: null, folder: [], worktreeId: null, startedAt: null, memoryBytes: null, stopPid: null },
    { ports: [8080, 8081], holder: { kind: 'outsideAgent' }, isServer: true, isAirplay: false, tool: 'node', name: null, app: null, script: 'serve-built-folder.mjs', folder: ['sample-shop'], worktreeId: null, startedAt: NOW_MS / 1000 - 4_080, memoryBytes: 128 * MIB, stopPid: null },
  ],
  outsidePrograms: {
    programs: [
      { name: 'Sample Browser', app: 'org.example.browser', plain: null, count: 9, cpuCores: 0.75, memoryBytes: 4 * GIB },
      { name: 'Sample Database', app: 'org.example.database', plain: null, count: 1, cpuCores: null, memoryBytes: 256 * MIB },
    ],
    rest: { programs: 12, count: 31, cpuCores: 0.25, memoryBytes: GIB },
    agents: [{ tool: 'codex', folder: ['sample-warehouse'], load: { memoryBytes: 2 * GIB, cpuCores: 1.5, commands: [], groups: [{ tool: 'rust', count: 3, memoryBytes: 2 * GIB, cpuCores: 1.5 }] } }],
  },
  weights: [
    { who: { kind: 'session', pid: 301 }, share: 0.1875 },
    { who: { kind: 'program', name: 'Sample Browser', app: 'org.example.browser' }, share: 0.125 },
    { who: { kind: 'agent', tool: 'codex', folder: ['sample-warehouse'] }, share: 0.125 },
  ],
};

describe('Monitor reads', () => {
  it.each([
    ['session-reading', 'step-trail', TRAIL],
    ['computer-load', 'load-ports', LOAD],
  ] as const)('types every field %s answers in %s', (crate, name, typed) => {
    expect(sample(crate, name)).toStrictEqual(typed);
  });
});
