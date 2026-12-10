import type { LevelPart } from '@/shared/ui/measure';
import type { LoadRead, MemoryPressure } from '@/shared/lib/work-status/tauri-work-status';

/** macOS counts memory in binary gigabytes, so a 64 GB Mac reads 64. */
const BYTES_PER_GB = 1024 ** 3;

/** The computer row's two now figures, each with its capacity and the level drawn under it. */
export interface ComputerFigures {
  /** Cores busy over the sample; `null` on the first sample after load was off or hidden. */
  coresUsed: number | null;
  coreCount: number;
  /** The listed agents' cores, then other programs'. */
  coreParts: LevelPart[];
  memoryUsedGb: number;
  memoryTotalGb: number;
  /** One segment per listed agent, heaviest first, then other programs. */
  memoryParts: LevelPart[];
  pressure: MemoryPressure;
}

/**
 * The figures of one good sample; `null` when it carries no reading of this computer. Agents are
 * the sessions whose pids the page sent; the rest of the use is other programs'. The heaviest
 * agent's segment takes the act colour while memory pressure is critical. O(sessions log sessions).
 */
export function computerFiguresOf(sample: LoadRead): ComputerFigures | null {
  const mac = sample.status === 'read' ? sample.mac : null;
  if (!mac) return null;
  const sessions = Object.values(sample.sessions);
  const coresUsed = mac.cpuCores;
  const agentCores = Math.min(coresUsed ?? 0, sessions.reduce((sum, session) => sum + (session.cpuCores ?? 0), 0));
  const memoryUsedGb = mac.memoryUsedBytes / BYTES_PER_GB;
  const agentMemory = sessions.map(session => session.memoryBytes / BYTES_PER_GB).sort((a, b) => b - a);
  const agentMemoryGb = agentMemory.reduce((sum, value) => sum + value, 0);
  const critical = mac.pressure === 'critical';
  return {
    coresUsed,
    coreCount: mac.coreCount,
    coreParts: coresUsed === null ? [] : [{ value: agentCores, tone: 'fill' }, { value: coresUsed - agentCores, tone: 'rest' }],
    memoryUsedGb,
    memoryTotalGb: mac.memoryTotalBytes / BYTES_PER_GB,
    memoryParts: [
      ...agentMemory.map((value, index): LevelPart => ({ value, tone: critical && index === 0 ? 'act' : 'fill' })),
      { value: Math.max(0, memoryUsedGb - agentMemoryGb), tone: 'rest' },
    ],
    pressure: mac.pressure,
  };
}
