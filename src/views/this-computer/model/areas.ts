import type { AgentElsewhere, LoadGroup, LoadRead, SessionLoad } from '@/shared/lib/work-status/tauri-work-status';
import { diskFiguresOf, gigabytes, outsideRowsOf, portLinesOf, programKindsOf, type DiskFigures, type MonitorSession, type OfferedDisk, type OutsideRows, type PortLine } from '@/widgets/work-monitor';

const KINDS_NAMED = 2;
/** The head of the programs, those past the named ones, and macOS. */
const PROGRAM_ROWS_BESIDE = 3;
const PROGRAMS_AT_LEAST = 5;
/** Below this a figure reads 0.0. */
const NOTHING = 0.05;

export interface SessionArea {
  session: MonitorSession;
  /** `null`: this session's programs were not read. */
  load: SessionLoad | null;
  kinds: readonly LoadGroup[];
}

export interface CommandArea {
  key: string;
  session: MonitorSession;
  kind: MonitorSession['agent']['background'][number]['kind'];
  step: MonitorSession['agent']['background'][number]['step'];
}

/** What the page says under the bars, apart from how it is drawn. */
export interface Areas {
  sessions: readonly SessionArea[];
  /** Commands that sessions left running in the background, the oldest first. No load is known of one. */
  commands: readonly CommandArea[];
  elsewhere: { busy: readonly (AgentElsewhere & { kinds: readonly LoadGroup[] })[]; /** Agents that use neither cores nor memory to speak of. */ resting: number };
  programs: OutsideRows;
  /** `null`: not read in this sample. */
  ports: readonly PortLine[] | null;
  /** `null`: not read, or Atlas offers nothing for it. */
  disk: DiskFigures | null;
}

const isResting = ({ load }: AgentElsewhere) => (load.cpuCores ?? 0) < NOTHING && gigabytes(load.memoryBytes) < NOTHING;

export function areasOf(sample: LoadRead, live: readonly MonitorSession[], disk: OfferedDisk | null): Areas {
  const sessions = live.map((session): SessionArea => {
    const load = session.agent.pid === null ? null : (sample.sessions[session.agent.pid] ?? null);
    return { session, load, kinds: programKindsOf(load?.groups ?? [], KINDS_NAMED) };
  });
  const commands = live
    .flatMap((session) => session.agent.background.map(({ step, kind }, index) => ({ key: `${session.key}:${step.startedAtMs}:${index}`, session, kind, step })))
    .sort((a, b) => a.step.startedAtMs - b.step.startedAtMs);
  const agents = sample.outsidePrograms?.agents ?? [];
  const busy = agents.filter((agent) => !isResting(agent)).map((agent) => ({ ...agent, kinds: programKindsOf(agent.load.groups, KINDS_NAMED) }));
  const resting = agents.length - busy.length;

  // As many programs are named as make their list as long as what stands beside it.
  const headed = (rows: number) => (rows > 0 ? rows + 1 : 0);
  const beside = headed(sessions.reduce((rows, { kinds }) => rows + 1 + kinds.length, 0)) + headed(commands.length) + headed(busy.length + Math.min(1, resting));
  return {
    sessions,
    commands,
    elsewhere: { busy, resting },
    programs: outsideRowsOf(sample, live, Math.max(PROGRAMS_AT_LEAST, beside - PROGRAM_ROWS_BESIDE)),
    ports: sample.ports && portLinesOf(sample.ports, live),
    disk: disk && diskFiguresOf(disk),
  };
}
