import type { AgentElsewhere, LoadGroup, LoadRead, OutsideProgram } from '@/shared/lib/work-status/tauri-work-status';
import type { ThisComputer } from '@/shared/lib/work-status/this-computer';

import type { MonitorSession } from '../../model/monitor-view';
import { gigabytes } from './units';

/** Below this a figure reads 0.0, and no bar is drawn. */
export const NOTHING = 0.05;
/** As it is written, to a tenth: a sum just under 1 is written 1.0 too. */
export const readsOneOrMore = (figure: number): boolean => figure >= 1 - NOTHING;
const COMMANDS_SHOWN = 4;

export interface Uses {
  /** `null`: not read, as in the first sample after the page was hidden. Never told as 0. */
  cores: number | null;
  gb: number;
  /** Of all the cores and of all the memory of this computer. */
  coresShare: number | null;
  gbShare: number;
}

type Mac = NonNullable<LoadRead['mac']>;
interface Load {
  cpuCores: number | null;
  memoryBytes: number;
}

export const usesOf = ({ cpuCores, memoryBytes }: Load, mac: Mac): Uses => ({
  cores: cpuCores,
  gb: gigabytes(memoryBytes),
  coresShare: cpuCores === null ? null : cpuCores / Math.max(1, mac.coreCount),
  gbShare: memoryBytes / Math.max(1, mac.memoryTotalBytes),
});

/** Of this computer, whichever is more. */
export const shareOf = ({ coresShare, gbShare }: Pick<Uses, 'coresShare' | 'gbShare'>): number => Math.max(coresShare ?? 0, gbShare);
const isNothing = ({ cores, gb }: Uses) => (cores ?? 0) < NOTHING && gb < NOTHING;

export type Command = MonitorSession['agent']['background'][number];

export interface SessionFacts {
  session: MonitorSession;
  /** All it uses; `null` where its programs were not read. */
  uses: Uses | null;
  /** By what it runs, the heaviest first. */
  kinds: readonly { key: string; group: LoadGroup; uses: Uses }[];
  /** The oldest first. */
  commands: readonly Command[];
  /** Since when it does nothing and waits for nobody; `null` for any other. */
  quietSinceMs: number | null;
}

export interface ProgramFacts {
  key: string;
  program: OutsideProgram;
  uses: Uses;
}

export interface AgentFacts {
  key: string;
  agent: AgentElsewhere;
  uses: Uses;
}

/** What one reading says. Its amounts together are what the computer itself says is used. */
export interface Facts {
  mac: Mac;
  /** Whether the reading has CPU figures; the first of a run has none. */
  isWhole: boolean;
  sessions: readonly SessionFacts[];
  agents: readonly AgentFacts[];
  /** The heaviest first, as Rust told it; `null` where no program outside sessions was named. */
  programs: readonly ProgramFacts[] | null;
  /** The programs Rust counted and did not name. */
  rest: { programs: number; uses: Uses } | null;
  /** What nothing above holds. */
  system: Uses;
  /** Who holds the largest share of this computer. */
  heaviest: string | null;
}

/** One program over many readings: its app, else the plain word it goes by, else its name; each kind apart, since an app and a name may read alike. */
export const programKey = ({ app, plain, name }: OutsideProgram): string => (app !== null ? `app:${app}` : plain !== null ? `plain:${plain}` : `name:${name}`);
const agentKey = ({ tool, folder }: Pick<AgentElsewhere, 'tool' | 'folder'>) => `${tool}:${folder.join('/')}`;

export const leadOf = {
  session: (key: string) => `session:${key}`,
  program: (key: string) => `program:${key}`,
  agent: (key: string) => `agent:${key}`,
};

function quietSince({ agent }: MonitorSession): number | null {
  if (agent.state !== 'quiet' && agent.state !== 'finished' && agent.state !== 'idle') return null;
  return agent.line.kind === 'finished' ? agent.line.endedAtMs : agent.lastSignAtMs;
}

/** Hands out what the computer says is used: an amount is counted another way than the computer's own, so together they may pass it. */
function sharesOut(mac: Mac) {
  let cores = mac.cpuCores;
  let bytes = mac.memoryUsedBytes;
  return {
    take({ cpuCores, memoryBytes }: Load): Uses {
      const taken = { cpuCores: cores === null || cpuCores === null ? null : Math.min(cpuCores, cores), memoryBytes: Math.min(memoryBytes, bytes) };
      cores = cores === null ? null : cores - (taken.cpuCores ?? 0);
      bytes -= taken.memoryBytes;
      return usesOf(taken, mac);
    },
    left: () => usesOf({ cpuCores: cores, memoryBytes: bytes }, mac),
  };
}

/** `null` while the computer itself was not read. */
export function factsOf(sample: LoadRead, sessions: readonly MonitorSession[]): Facts | null {
  const { mac, outsidePrograms } = sample;
  if (mac === null) return null;
  const { take, left } = sharesOut(mac);
  const of = sessions.map((session): SessionFacts => {
    const load = session.agent.pid === null ? undefined : sample.sessions[session.agent.pid];
    const kinds = (load?.groups ?? []).map((group) => ({ key: group.tool, group, uses: usesOf(group, mac) }));
    return {
      session,
      uses: load ? take(load) : null,
      kinds: kinds.filter((kind) => !isNothing(kind.uses)),
      commands: session.agent.background.toSorted((a, b) => a.step.startedAtMs - b.step.startedAtMs).slice(0, COMMANDS_SHOWN),
      quietSinceMs: quietSince(session),
    };
  });
  const agents = (outsidePrograms?.agents ?? [])
    .map((agent) => ({ key: agentKey(agent), agent, uses: take(agent.load) }))
    .sort((a, b) => shareOf(b.uses) - shareOf(a.uses));
  const programs = outsidePrograms?.programs.map((program) => ({ key: programKey(program), program, uses: take(program) })) ?? null;
  const rest = outsidePrograms?.rest ? { programs: outsidePrograms.rest.programs, uses: take(outsidePrograms.rest) } : null;

  const named = (who: LoadRead['weights'][number]['who']): string | null => {
    if (who.kind === 'agent') return leadOf.agent(agentKey(who));
    if (who.kind === 'program') {
      const program = programs?.find((each) => each.program.name === who.name && each.program.app === who.app);
      return program ? leadOf.program(program.key) : null;
    }
    const facts = of.find(({ session }) => session.agent.pid === who.pid);
    return facts?.uses ? leadOf.session(facts.session.key) : null;
  };
  let heaviest: string | null = null;
  for (const { who, share } of sample.weights) {
    if (share < 0.01) break;
    heaviest = named(who);
    if (heaviest !== null) break;
  }
  return { mac, isWhole: mac.cpuCores !== null, sessions: of, agents, programs, rest, system: left(), heaviest };
}

/** All of `rows` as one. */
export function sumOf(rows: readonly (Uses | null)[], { mac, isWhole }: Pick<Facts, 'mac' | 'isWhole'>): Uses {
  const read = rows.filter((uses) => uses !== null);
  const cored = read.filter((uses) => uses.cores !== null);
  const isCored = isWhole && (cored.length > 0 || read.length === 0);
  const cores = cored.reduce((sum, uses) => sum + uses.cores!, 0);
  return {
    cores: isCored ? cores : null,
    gb: read.reduce((sum, { gb }) => sum + gb, 0),
    coresShare: isCored ? cores / Math.max(1, mac.coreCount) : null,
    gbShare: read.reduce((sum, { gbShare }) => sum + gbShare, 0),
  };
}

/** The computer by the figures the foot of the window already says, with nobody named; `null` where it says none. */
export function toldSample(told: ThisComputer): LoadRead | null {
  if (typeof told !== 'object') return null;
  const { cpuCores, coreCount, memoryUsedBytes, memoryTotalBytes, isMemoryShort } = told;
  return {
    status: 'read', sessions: {}, ports: null, outsidePrograms: null, weights: [],
    mac: { cpuCores, coreCount, memoryUsedBytes, memoryTotalBytes, pressure: isMemoryShort ? 'warning' : 'normal', gpuPercent: null, loadAverage1: null },
  };
}
