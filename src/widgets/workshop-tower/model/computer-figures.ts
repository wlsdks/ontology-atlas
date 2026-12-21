import type { LoadRead, MemoryPressure } from '@/shared/lib/work-status/tauri-work-status';

/** macOS counts memory in binary gigabytes, so a 64 GB Mac reads 64. */
const BYTES_PER_GB = 1024 ** 3;

/** This computer's totals: cores and memory in use, each against all it has. */
export interface ComputerFigures {
  /** Cores busy over the sample; `null` on the first sample after load was off or hidden. */
  coresUsed: number | null;
  coreCount: number;
  memoryUsedGb: number;
  memoryTotalGb: number;
  pressure: MemoryPressure;
}

/** The totals of one good sample; `null` when it carries no reading of this computer. O(1). */
export function computerFiguresOf(sample: LoadRead): ComputerFigures | null {
  const mac = sample.status === 'read' ? sample.mac : null;
  if (!mac) return null;
  return {
    coresUsed: mac.cpuCores,
    coreCount: mac.coreCount,
    memoryUsedGb: mac.memoryUsedBytes / BYTES_PER_GB,
    memoryTotalGb: mac.memoryTotalBytes / BYTES_PER_GB,
    pressure: mac.pressure,
  };
}
