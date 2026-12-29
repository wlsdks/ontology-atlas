import { describe, expect, it } from 'vitest';
import type { LoadRead, MacLoad } from '../tauri-work-status';
import { CALM_SAMPLES, FULL_SAMPLES, NO_PRESSURE, nextPressure, type LoadPressure } from './load';

const MIB = 1024 * 1024;

const mac = (patch: Partial<MacLoad> = {}): MacLoad => ({
  memoryUsedBytes: 20_000 * MIB, memoryTotalBytes: 65_536 * MIB, pressure: 'normal', cpuCores: 2, coreCount: 18, gpuPercent: 31, loadAverage1: null, ...patch,
});
const sample = (patch: Partial<MacLoad> = {}): LoadRead => ({ status: 'read', sessions: {}, mac: mac(patch), ports: null, outsidePrograms: null, weights: [] });
const FAILED: LoadRead = { status: 'failed', sessions: {}, mac: null, ports: null, outsidePrograms: null, weights: [] };

const after = (samples: LoadRead[], from: LoadPressure = NO_PRESSURE) => samples.reduce(nextPressure, from);
const repeat = (count: number, read: LoadRead) => Array.from({ length: count }, () => read);

describe('nextPressure', () => {
  const fullCpu = sample({ cpuCores: 9, coreCount: 10 });
  const calm = sample();

  it('warns of full CPU only after six samples in a row at or over 90 percent', () => {
    expect(after(repeat(FULL_SAMPLES - 1, fullCpu)).cpu.warning).toBe(false);
    expect(after([...repeat(FULL_SAMPLES - 1, fullCpu), calm, fullCpu]).cpu.warning).toBe(false);
    expect(after(repeat(FULL_SAMPLES, fullCpu)).cpu.warning).toBe(true);
  });

  it('keeps a warning until six samples in a row fall below', () => {
    const warned = after(repeat(FULL_SAMPLES, fullCpu));
    expect(after(repeat(CALM_SAMPLES - 1, calm), warned).cpu.warning).toBe(true);
    expect(after(repeat(CALM_SAMPLES, calm), warned).cpu.warning).toBe(false);
  });

  it('warns of memory on macOS level warning or critical for two samples', () => {
    expect(after([sample({ pressure: 'warning' })]).memory.warning).toBe(false);
    expect(after([sample({ pressure: 'warning' }), sample({ pressure: 'critical' })]).memory.warning).toBe(true);
  });

  it('warns of a full GPU, and says nothing of a GPU the Mac does not report', () => {
    expect(after(repeat(FULL_SAMPLES, sample({ gpuPercent: 95 }))).gpu.warning).toBe(true);
    expect(after(repeat(FULL_SAMPLES * 2, sample({ gpuPercent: null }))).gpu.warning).toBe(false);
  });

  it('counts a missing CPU figure as below the line', () => {
    expect(after(repeat(FULL_SAMPLES, sample({ cpuCores: null }))).cpu.warning).toBe(false);
  });

  it('clears every header warning on a failed sample', () => {
    const warned = after([...repeat(FULL_SAMPLES, sample({ cpuCores: 18, gpuPercent: 99, pressure: 'critical' }))]);
    expect([warned.memory.warning, warned.cpu.warning, warned.gpu.warning]).toEqual([true, true, true]);
    expect(nextPressure(warned, FAILED)).toEqual(NO_PRESSURE);
  });
});
