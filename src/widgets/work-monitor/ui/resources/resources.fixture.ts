import type { LoadGroup, LoadRead, SessionLoad } from '@/shared/lib/work-status/tauri-work-status';

export const GB = 1024 ** 3;

export const holds = (cpuCores: number | null, gb: number, groups: LoadGroup[] = []): SessionLoad => ({ cpuCores, memoryBytes: gb * GB, commands: [], groups, stepCpuCores: null });

/** Eight cores, two of them used, and 16 GB, ten of them used; nothing holds any of it yet. */
export const sampleOf = (patch: Partial<LoadRead> = {}): LoadRead => ({
  status: 'read',
  sessions: {},
  mac: { memoryUsedBytes: 10 * GB, memoryTotalBytes: 16 * GB, pressure: 'normal', cpuCores: 2, coreCount: 8, gpuPercent: null, loadAverage1: 1},
  ports: [],
  outsidePrograms: { programs: [], rest: null, agents: [] },
  weights: [],
  ...patch,
});
