import type { AgentElsewhere, LoadGroup, LoadRead, OutsideProgram, ProgramSum, SessionLoad } from '@/shared/lib/work-status/tauri-work-status';

import type { MonitorSession } from '../../model/monitor-view';
import { gigabytes } from './resource-form';

const SMALL_CORES = 0.1;
const SMALL_GB = 0.1;

export interface SessionPrograms {
  session: MonitorSession;
  /** `null`: this session's programs were not read. */
  load: SessionLoad | null;
}

/** One row a session, and those with next to nothing as one row of tiles once there are two. */
export function sessionProgramsOf(sample: LoadRead, sessions: readonly MonitorSession[]): { rows: SessionPrograms[]; small: MonitorSession[] } {
  const all = sessions.map(session => ({ session, load: session.agent.pid === null ? null : (sample.sessions[session.agent.pid] ?? null) }));
  const isSmall = ({ load }: SessionPrograms) => load !== null && load.cpuCores !== null && load.cpuCores < SMALL_CORES && gigabytes(load.memoryBytes) < SMALL_GB;
  const small = all.filter(isSmall);
  return small.length > 1 ? { rows: all.filter(row => !isSmall(row)), small: small.map(({ session }) => session) } : { rows: all, small: [] };
}

export interface ProgramKinds {
  /** Heaviest first. */
  named: LoadGroup[];
  /** Processes not named; `allSmall` when each of their kinds is under 0.1 core and 0.1 GB. */
  others: number;
  allSmall: boolean;
}

export function programKindsOf(groups: readonly LoadGroup[], namedAtMost: number): ProgramKinds {
  const coresOf = (group: LoadGroup) => (group.cpuCores !== null && group.cpuCores >= SMALL_CORES ? group.cpuCores : 0);
  const large = groups
    .filter(group => coresOf(group) > 0 || gigabytes(group.memoryBytes) >= SMALL_GB)
    .sort((a, b) => coresOf(b) - coresOf(a) || b.memoryBytes - a.memoryBytes);
  const named = large.slice(0, namedAtMost);
  const others = groups.filter(group => !named.includes(group)).reduce((count, group) => count + group.count, 0);
  return { named, others, allSmall: large.length === named.length };
}

/** `null` cores: none of them was read. */
export interface Held {
  cores: number | null;
  gb: number;
}

const heldBy = ({ cpuCores, memoryBytes }: Pick<ProgramSum, 'cpuCores' | 'memoryBytes'>): Held => ({ cores: cpuCores, gb: gigabytes(memoryBytes) });
const together = (parts: readonly Held[]): Held => ({
  cores: parts.every(({ cores }) => cores === null) ? null : parts.reduce((sum, { cores }) => sum + (cores ?? 0), 0),
  gb: parts.reduce((sum, { gb }) => sum + gb, 0),
});

export interface ElsewhereRows {
  /** Largest memory first, as Rust gives them. */
  named: AgentElsewhere[];
  more: (Held & { count: number }) | null;
}

/** The agents that work outside this repository, those past `namedAtMost` as one sum. */
export function elsewhereRowsOf(sample: LoadRead, namedAtMost: number): ElsewhereRows {
  const agents = sample.outsidePrograms?.agents ?? [];
  const past = agents.slice(namedAtMost).map(({ load }) => heldBy(load));
  return { named: agents.slice(0, namedAtMost), more: past.length > 0 ? { count: past.length, ...together(past) } : null };
}

export interface OutsideRows {
  /** `null`: not read in this sample. */
  named: (Held & { name: string })[] | null;
  more: (Held & { count: number }) | null;
  /** What is left of the computer's own figure; the programs past Rust's cap are in it, for it counts them as processes. */
  system: Held | null;
  /** It holds more of the cores or the memory in use than all the others together, so it is named first. */
  isSystemLargest: boolean;
}

/** The programs that hold the most of this computer, by cores or by memory, whichever is the larger share; largest memory first. */
function largestOf(programs: readonly OutsideProgram[], mac: LoadRead['mac'], count: number): ReadonlySet<OutsideProgram> {
  const shareOf = ({ cpuCores, memoryBytes }: OutsideProgram) =>
    mac === null ? 0 : Math.max((cpuCores ?? 0) / mac.coreCount, memoryBytes / mac.memoryTotalBytes);
  return new Set([...programs].sort((a, b) => shareOf(b) - shareOf(a)).slice(0, count));
}

/** The largest programs outside sessions, the other named ones as a sum, and what is left of the computer. */
export function outsideRowsOf(sample: LoadRead, sessions: readonly MonitorSession[], namedAtMost: number): OutsideRows {
  const programs: OutsideProgram[] | null = sample.outsidePrograms?.programs ?? null;
  const largest = largestOf(programs ?? [], sample.mac, namedAtMost);
  const past = programs?.filter(program => !largest.has(program)).map(heldBy) ?? [];
  const accounted = together([
    ...(programs ?? []).map(heldBy),
    ...(sample.outsidePrograms?.agents ?? []).map(({ load }) => heldBy(load)),
    ...sessions.flatMap(({ agent }) => {
      const load = agent.pid === null ? undefined : sample.sessions[agent.pid];
      return load ? [heldBy(load)] : [];
    }),
  ]);
  const { mac } = sample;
  const system = mac && {
    cores: mac.cpuCores === null ? null : Math.max(0, mac.cpuCores - (accounted.cores ?? 0)),
    gb: Math.max(0, gigabytes(mac.memoryUsedBytes) - accounted.gb),
  };
  return {
    named: programs?.filter(program => largest.has(program)).map(program => ({ name: program.name, ...heldBy(program) })) ?? null,
    more: past.length > 0 ? { count: past.length, ...together(past) } : null,
    system,
    isSystemLargest: system !== null && ((system.cores !== null && system.cores > (accounted.cores ?? 0)) || system.gb > accounted.gb),
  };
}
