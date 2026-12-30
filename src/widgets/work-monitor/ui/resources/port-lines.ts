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
  /** The bundle identifier of the app it belongs to. */
  app: string | null;
  /** Started by a person or an agent, whoever holds it; an app or a part of macOS is none. */
  isServer: boolean;
  /** macOS's AirPlay receiver, which the person can switch off. */
  isAirplay: boolean;
  script: string | null;
  /** Such as `main-5/web`; `null` when the folder has no name to show. */
  folder: string | null;
  /** The worktree of this repository it runs in, as Rust tells it by the path; `null`: in none. */
  worktreeId: string | null;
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
    .flatMap(({ ports, holder, tool, name, app, isServer, isAirplay, script, folder, worktreeId, startedAt, memoryBytes, stopPid }): PortLine[] => {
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
        app,
        isServer,
        isAirplay,
        script,
        folder: folder.length > 0 ? folder.join('/') : null,
        worktreeId,
        startedAtMs: startedAt === null ? null : startedAt * 1000,
        memoryBytes,
        server: stopPid === null || startedAt === null ? null : { pid: stopPid, startSecond: startedAt, ports, sessionPid: holder.kind === 'session' ? holder.pid : null },
      }];
    })
    .sort(inOrder);
}

/** An app or a system program with every port its processes listen on. */
export interface AppPorts extends Pick<PortLine, 'key' | 'ports' | 'holder' | 'tool' | 'name' | 'app' | 'startedAtMs'> {
  /** Of its processes that run in a folder with a name to show. */
  folders: readonly string[];
}

const earlier = (a: number | null, b: number | null) => (a === null || b === null ? (a ?? b) : Math.min(a, b));

/** What is no server, by lowest port, one entry for each app: processes of one app, or of one name, are joined, with the oldest time. */
export function appPortsOf(lines: readonly PortLine[]): AppPorts[] {
  const apps = new Map<string, AppPorts>();
  for (const line of lines) {
    if (line.isServer) continue;
    const { ports, holder, tool, name, app, folder, startedAtMs } = line;
    const key = `${holder}:${app ?? name ?? tool}`;
    const known = apps.get(key);
    apps.set(key, {
      key, holder, tool, name, app,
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
