import { compareText } from '@/shared/lib/locale-text/text-order';
import type { LoadTool, PortRow, ServerStopOffer } from '@/shared/lib/work-status/tauri-work-status';

import type { MonitorSession } from '../../model/monitor-view';

export interface PortLine {
  /** The port and who holds it: two programs may listen on one port. */
  key: string;
  port: number;
  /** `null`: a program outside sessions. */
  session: MonitorSession | null;
  tool: LoadTool;
  name: string | null;
  memoryBytes: number | null;
  offer: ServerStopOffer | null;
}

const inOrder = (a: PortLine, b: PortLine) =>
  Number(a.session === null) - Number(b.session === null) || a.port - b.port || (a.session?.number ?? 0) - (b.session?.number ?? 0) || compareText(a.key, b.key);

/** Sessions' ports first, then the others, each by port; a session that has just left the page has no line. */
export function portLinesOf(rows: readonly PortRow[], sessions: readonly MonitorSession[]): PortLine[] {
  const byPid = new Map(sessions.map(session => [session.agent.pid, session]));
  return rows
    .flatMap(({ port, holder, tool, name, memoryBytes, stop }): PortLine[] => {
      if (holder.kind === 'outside') return [{ key: `${port}:outside:${name ?? ''}`, port, session: null, tool, name, memoryBytes, offer: null }];
      const session = byPid.get(holder.pid);
      return session ? [{ key: `${port}:${session.key}`, port, session, tool, name, memoryBytes, offer: stop }] : [];
    })
    .sort(inOrder);
}

/** `lines` with each of `kept` that has left them, in its own place. */
export function withKeptLines(lines: readonly PortLine[], kept: readonly PortLine[]): PortLine[] {
  const present = new Set(lines.map(line => line.key));
  return [...lines, ...kept.filter(line => !present.has(line.key))].sort(inOrder);
}
