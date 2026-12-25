import { compareText } from '@/shared/lib/locale-text/text-order';
import type { LoadTool, PortHolder, PortRow, ShownServer } from '@/shared/lib/work-status/tauri-work-status';

import type { MonitorSession } from '../../model/monitor-view';

export interface PortLine {
  /** Its lowest port and who holds it: two programs may listen on one port. */
  key: string;
  /** Ascending; never empty. */
  ports: readonly number[];
  /** `null`: no session of this page holds it. */
  session: MonitorSession | null;
  holder: PortHolder['kind'];
  tool: LoadTool;
  name: string | null;
  script: string | null;
  /** Such as `main-5/web`; `null` when the folder has no name to show. */
  folder: string | null;
  startedAtMs: number | null;
  memoryBytes: number | null;
  /** `null`: no Stop for it. */
  server: ShownServer | null;
}

/** Its ports as words that already start with a colon take them: "4400, :24678". */
export const portsText = ({ ports }: Pick<PortLine, 'ports'>): string => ports.join(', :');

const GROUP: Record<PortHolder['kind'], number> = { session: 0, outsideAgent: 1, agent: 1, outside: 2, macos: 4 };
const NO_FOLDER = 3;
const groupOf = ({ holder, folder }: PortLine) => (holder === 'outside' && folder === null ? NO_FOLDER : GROUP[holder]);

const inOrder = (a: PortLine, b: PortLine) =>
  groupOf(a) - groupOf(b) || (a.session?.number ?? 0) - (b.session?.number ?? 0) || a.ports[0]! - b.ports[0]! || compareText(a.key, b.key);

/**
 * Sessions' servers by number, then those of agents outside, of a folder, of an app and of macOS, each by lowest port;
 * a session that has just left the page has no line.
 */
export function portLinesOf(rows: readonly PortRow[], sessions: readonly MonitorSession[]): PortLine[] {
  const byPid = new Map(sessions.map(session => [session.agent.pid, session]));
  const seen = new Map<string, number>();
  return rows
    .flatMap(({ ports, holder, tool, name, script, folder, startedAt, memoryBytes, stopPid }): PortLine[] => {
      const session = holder.kind === 'session' ? (byPid.get(holder.pid) ?? null) : null;
      if (holder.kind === 'session' && session === null) return [];
      const place = `${ports[0]}:${session?.key ?? `${holder.kind}:${script ?? name ?? tool}`}`;
      const alike = seen.get(place) ?? 0;
      seen.set(place, alike + 1);
      return [{
        key: alike === 0 ? place : `${place}:${alike + 1}`,
        ports,
        session,
        holder: holder.kind,
        tool,
        name,
        script,
        folder: folder.length > 0 ? folder.join('/') : null,
        startedAtMs: startedAt === null ? null : startedAt * 1000,
        memoryBytes,
        server: session === null || holder.kind !== 'session' || stopPid === null || startedAt === null ? null : { pid: stopPid, startSecond: startedAt, ports, sessionPid: holder.pid },
      }];
    })
    .sort(inOrder);
}

/** The kinds a development server runs as. An app such as a container manager has a working folder too. */
const SERVER_TOOLS: ReadonlySet<LoadTool> = new Set(['node', 'python', 'java']);

/** Runs a script, or a server's kind of program in a folder of its own; whoever holds it, but never macOS. */
const runsServer = ({ holder, script, folder, tool }: PortLine): boolean => holder !== 'macos' && (script !== null || (folder !== null && SERVER_TOOLS.has(tool)));

/** What a session or an agent holds, whatever it is; outside them what runs a server, or may: Node.js without a script, a folder or an app's name. */
export const isServer = (line: PortLine): boolean => {
  if (line.holder !== 'outside') return line.holder !== 'macos';
  return runsServer(line) || (line.name === null && SERVER_TOOLS.has(line.tool));
};

/** The development servers nobody of this page holds. */
export const serversLeftOn = (lines: readonly PortLine[]): PortLine[] => lines.filter(line => line.session === null && runsServer(line));

/** An app or a system program with every port its processes listen on. */
export interface AppPorts extends Pick<PortLine, 'key' | 'ports' | 'holder' | 'tool' | 'name' | 'startedAtMs'> {
  /** Of its processes that run in a folder with a name to show. */
  folders: readonly string[];
}

const earlier = (a: number | null, b: number | null) => (a === null || b === null ? (a ?? b) : Math.min(a, b));

/** What is no server, by lowest port, one entry for each app: processes of one name are joined, with the oldest time. */
export function appPortsOf(lines: readonly PortLine[]): AppPorts[] {
  const apps = new Map<string, AppPorts>();
  for (const line of lines) {
    if (isServer(line)) continue;
    const { ports, holder, tool, name, folder, startedAtMs } = line;
    const key = `${holder}:${name ?? tool}`;
    const known = apps.get(key);
    apps.set(key, {
      key, holder, tool, name,
      ports: [...new Set([...(known?.ports ?? []), ...ports])].sort((a, b) => a - b),
      folders: [...new Set([...(known?.folders ?? []), ...(folder === null ? [] : [folder])])],
      startedAtMs: known ? earlier(known.startedAtMs, startedAtMs) : startedAtMs,
    });
  }
  return [...apps.values()].sort((a, b) => a.ports[0]! - b.ports[0]! || compareText(a.key, b.key));
}

/** `lines` with each of `kept` that has left them, in its own place. */
export function withKeptLines(lines: readonly PortLine[], kept: readonly PortLine[]): PortLine[] {
  const present = new Set(lines.map(line => line.key));
  return [...lines, ...kept.filter(line => !present.has(line.key))].sort(inOrder);
}
