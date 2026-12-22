import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type { LoadRead, ServerStop, StepTrailRead } from './tauri-work-status';
import type { FieldLightsRead, FieldRead } from './tauri-work-status-field';

/** The answers `src-tauri/src/work_status/contract_samples/mod.rs` compares with its Rust structs. */
const sample = (name: string): unknown =>
  JSON.parse(readFileSync(path.join(process.cwd(), 'src-tauri/src/work_status/contract_samples', `${name}.json`), 'utf8'));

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
          failed: false,
          files: [{ worktreeId: 'feat-export-csv', path: 'src/export/rows.ts', act: 'read' }],
        },
        {
          seq: 0,
          tool: 'Edit',
          line: { words: ['src/export/csv.ts'], description: null, scriptLines: null, kind: null },
          startedAtMs: NOW_MS - 120_000,
          endedAtMs: NOW_MS - 119_000,
          failed: false,
          files: [{ worktreeId: 'feat-export-csv', path: 'src/export/csv.ts', act: 'change' }],
        },
        {
          seq: 1,
          tool: 'Bash',
          line: { words: ['pnpm', 'vitest', 'run', 'src/export'], description: 'Run the export tests', scriptLines: null, kind: 'test' },
          startedAtMs: NOW_MS - 45_000,
          endedAtMs: null,
          failed: false,
          files: [],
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
          failed: true,
          files: [],
        },
      ],
    },
  ],
  gone: [{ pid: 301, subagent: 2 }],
};

const FIELD: FieldRead = {
  status: 'read',
  generation: 3,
  files: 11,
  filesPerDot: 1,
  folders: [
    { path: 'src', name: 'src', kind: 'folder', level: 1, x: 0, y: 0, w: 448, h: 480, files: 8, firstDot: 0, dots: 9 },
    { path: 'src/export', name: 'export', kind: 'folder', level: 2, x: 4, y: 28, w: 220, h: 448, files: 4, firstDot: 0, dots: 4 },
    { path: 'src/dates', name: 'dates', kind: 'folder', level: 2, x: 228, y: 28, w: 216, h: 336, files: 3, firstDot: 4, dots: 4 },
    { path: '', name: '', kind: 'loose', level: 2, x: 228, y: 368, w: 216, h: 108, files: 1, firstDot: 8, dots: 1 },
    { path: '', name: '', kind: 'other', level: 1, x: 452, y: 0, w: 188, h: 480, files: 3, firstDot: 9, dots: 3 },
  ],
  leaves: [
    { firstDot: 0, dots: 4, pitch: 104.5 },
    { firstDot: 4, dots: 4, pitch: 104.5 },
    { firstDot: 8, dots: 1, pitch: 104.5 },
    { firstDot: 9, dots: 3, pitch: 104.5 },
  ],
  positions: 'wAPACIAKwAjAA8AWgArAFqARAAdgGAAH/////2AYgBEAFWAaICIABSAiAA8gIgAZ',
  leftOut: ['chore-lint-rules'],
};

const LIGHTS: FieldLightsRead = {
  generation: 3,
  serial: 7,
  whole: false,
  lights: [
    {
      dot: 0,
      path: 'src/export/csv.ts',
      hands: [
        { pid: 301, subagent: null, readAtMs: NOW_MS - 200_000, changedAtMs: NOW_MS - 119_000 },
        { pid: 301, subagent: 1, readAtMs: NOW_MS - 240_000, changedAtMs: null },
      ],
      uncommitted: [
        { worktreeId: 'feat-export-csv', changedAtMs: NOW_MS - 119_000 },
        { worktreeId: 'fix-date-format', changedAtMs: NOW_MS - 700_000 },
      ],
      isNew: false,
      isFolder: false,
    },
    {
      dot: 4,
      path: 'src/dates/format.ts',
      hands: [{ pid: 302, subagent: null, readAtMs: NOW_MS - 400_000, changedAtMs: null }],
      uncommitted: [],
      isNew: false,
      isFolder: false,
    },
    {
      dot: 11,
      path: 'notes/',
      hands: [],
      uncommitted: [{ worktreeId: 'feat-export-csv', changedAtMs: null }],
      isNew: true,
      isFolder: true,
    },
  ],
  gone: ['src/export/rows.ts'],
  more: 0,
  leftOut: ['chore-lint-rules'],
};

const LOAD: LoadRead = {
  status: 'read',
  sessions: {
    301: { memoryBytes: 3 * GIB, cpuCores: 2.25, groups: [{ tool: 'node', count: 4, memoryBytes: 3 * GIB, cpuCores: 2.25 }], stepCpuCores: 1.75 },
  },
  mac: {
    memoryUsedBytes: 24 * GIB, memoryTotalBytes: 32 * GIB, pressure: 'normal', cpuCores: 4.5, coreCount: 12, gpuPercent: 12, loadAverage1: 5.25,
  },
  ports: [
    { ports: [3000], holder: { kind: 'session', pid: 301 }, tool: 'node', name: null, script: 'vite.js', processes: 1, folder: ['feat-export-csv', 'web'], startedAt: NOW_MS / 1000 - 2_460, memoryBytes: 512 * MIB, stop: { id: 4 } },
    { ports: [5432, 5433], holder: { kind: 'outside' }, tool: 'other', name: 'Sample Database', script: null, processes: 1, folder: [], startedAt: null, memoryBytes: null, stop: null },
    { ports: [8080, 8081], holder: { kind: 'outsideAgent' }, tool: 'node', name: null, script: 'serve-built-folder.mjs', processes: 2, folder: ['sample-shop'], startedAt: NOW_MS / 1000 - 4_080, memoryBytes: 128 * MIB, stop: null },
  ],
  outsidePrograms: {
    programs: [
      { name: 'Sample Browser', count: 9, cpuCores: 0.75, memoryBytes: 4 * GIB },
      { name: 'Sample Database', count: 1, cpuCores: null, memoryBytes: 256 * MIB },
    ],
    rest: { count: 31, cpuCores: 0.25, memoryBytes: GIB },
  },
};

const STOPPED: ServerStop = { status: 'stopped', memoryBytes: 512 * MIB };

describe('Monitor reads', () => {
  it.each([
    ['step-trail', TRAIL],
    ['field', FIELD],
    ['field-names', ['src/export/csv.ts']],
    ['field-lights', LIGHTS],
    ['load-ports', LOAD],
    ['stop-server', STOPPED],
  ])('types every field Rust answers in %s', (name, typed) => {
    expect(sample(name)).toStrictEqual(typed);
  });

  it('places every dot of the sample field inside its folder, a hole apart', () => {
    const bytes = Buffer.from(FIELD.positions, 'base64');
    const holes: number[] = [];
    for (const plate of FIELD.folders) {
      for (let dot = plate.firstDot; dot < plate.firstDot + plate.dots; dot += 1) {
        const [x, y] = [bytes.readUInt16LE(dot * 4) / 16, bytes.readUInt16LE(dot * 4 + 2) / 16];
        if (bytes.readUInt32LE(dot * 4) === 0xffff_ffff) {
          if (plate.level === 1) holes.push(dot);
          continue;
        }
        expect(x > plate.x && x < plate.x + plate.w && y > plate.y && y < plate.y + plate.h, `dot ${dot}`).toBe(true);
      }
    }
    expect(holes).toEqual([6]);
    expect(bytes).toHaveLength((FIELD.files + holes.length) * 4);
  });
});
