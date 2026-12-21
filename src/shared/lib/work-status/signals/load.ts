import type { LoadRead, MacLoad } from '../tauri-work-status';

/** CPU or GPU use at or over this percent counts as full (a guess the spec names). */
export const FULL_PERCENT = 90;
/** Samples in a row at full before the header warns: 30 s at one sample in five seconds. */
export const FULL_SAMPLES = 6;
/** Samples in a row at macOS's warning or critical memory level before the header warns. */
export const MEMORY_PRESSURE_SAMPLES = 2;
/** Samples in a row below the line before a warning stops. */
export const CALM_SAMPLES = 6;

/** One header warning's run of samples. */
export interface PressureRun {
  warning: boolean;
  over: number;
  under: number;
}

/** The header's memory, CPU and GPU warnings: `header.memory`, `.cpu`, `.gpu`. */
export interface LoadPressure {
  memory: PressureRun;
  cpu: PressureRun;
  gpu: PressureRun;
}

const CALM: PressureRun = { warning: false, over: 0, under: 0 };
export const NO_PRESSURE: LoadPressure = { memory: CALM, cpu: CALM, gpu: CALM };

function nextRun(run: PressureRun, over: boolean, samplesToWarn: number): PressureRun {
  if (over) {
    const overCount = run.over + 1;
    return { warning: run.warning || overCount >= samplesToWarn, over: overCount, under: 0 };
  }
  const underCount = run.under + 1;
  return { warning: run.warning && underCount < CALM_SAMPLES, over: 0, under: underCount };
}

/** Whether the whole Mac's CPU stands at `percent` or more, full by default; a missing figure does not. Multiplied, not divided, so 90 % of the cores is exactly full. */
export function cpuFull(mac: MacLoad, percent: number = FULL_PERCENT): boolean {
  return mac.cpuCores !== null && mac.coreCount > 0 && mac.cpuCores * 100 >= percent * mac.coreCount;
}

/**
 * The header's warnings after one sample. Memory warns on macOS's own level at warning or critical
 * for two samples; CPU or GPU at 90 % or more for six. Each stops after six samples below. A
 * missing figure counts as below, and a failed sample clears every warning: Atlas says less.
 */
export function nextPressure(previous: LoadPressure, read: LoadRead): LoadPressure {
  const mac = read.status === 'read' ? read.mac : null;
  if (!mac) return NO_PRESSURE;
  return {
    memory: nextRun(previous.memory, mac.pressure !== 'normal', MEMORY_PRESSURE_SAMPLES),
    cpu: nextRun(previous.cpu, cpuFull(mac), FULL_SAMPLES),
    gpu: nextRun(previous.gpu, mac.gpuPercent !== null && mac.gpuPercent >= FULL_PERCENT, FULL_SAMPLES),
  };
}
