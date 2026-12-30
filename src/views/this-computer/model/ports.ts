import type { ServerEnded } from '@/shared/contract/work-status';
import type { PortTried } from '@/shared/lib/work-status/tauri-work-status';
import { calendarDaysBetween } from '@/shared/lib/locale-text/calendar-days';
import { appPortsOf, type Facts, gigabytes, type MonitorSession, type PortLine } from '@/widgets/work-monitor';

/** The ports most development servers and databases start on. */
export const COMMON_PORTS = [3000, 4000, 5000, 5173, 5432, 7000, 8000, 8080] as const;
const HIGHEST_PORT = 65_535;
/** As many as Rust tries at one ask. */
const NEIGHBOURS = 9;

/** `null` while the text is no port's number. */
export function portOf(text: string): number | null {
  const port = /^\d{1,5}$/.test(text) ? Number(text) : 0;
  return port >= 1 && port <= HIGHEST_PORT ? port : null;
}

/** Who has a port: a program the reading names, else what trying the port told; `null` until it was tried. */
export type PortFact = { kind: 'held'; line: PortLine } | { kind: PortTried['state'] } | null;
export type Tried = ReadonlyMap<number, PortTried['state']>;

export function factOf(port: number, lines: readonly PortLine[], tried: Tried): PortFact {
  const line = lines.find((each) => each.ports.includes(port));
  if (line) return { kind: 'held', line };
  const state = tried.get(port);
  return state ? { kind: state } : null;
}

/** The ports around `port`, the nearest first and of two as near the higher one. */
export function neighboursOf(port: number): number[] {
  const near: number[] = [];
  for (let away = 1; near.length < NEIGHBOURS; away += 1) {
    for (const each of [port + away, port - away]) if (each >= 1 && each <= HIGHEST_PORT && near.length < NEIGHBOURS) near.push(each);
  }
  return near;
}

/** Sessions by number, then the rest by how long they have run, the longest first. */
export const inTabOrder = (servers: readonly PortLine[]): PortLine[] =>
  [...servers].sort((a, b) => (a.session?.number ?? Infinity) - (b.session?.number ?? Infinity) || (a.startedAtMs ?? Infinity) - (b.startedAtMs ?? Infinity) || a.ports[0]! - b.ports[0]!);

/** The server that opens by itself. */
export const newestOf = (servers: readonly PortLine[]): PortLine | null =>
  servers.reduce<PortLine | null>((newest, each) => (newest === null || (each.startedAtMs ?? 0) > (newest.startedAtMs ?? 0) ? each : newest), null);

export interface CommonHolder {
  key: string;
  holder: { kind: 'line'; line: PortLine } | { kind: 'taken' | 'unsure' };
  ports: readonly number[];
}

/** The common ports by who has them; `untried` are those nothing is known of yet. */
export function commonOf(factAt: (port: number) => PortFact): { free: number[]; untried: number[]; held: CommonHolder[] } {
  const free: number[] = [];
  const untried: number[] = [];
  const held = new Map<string, CommonHolder & { ports: number[] }>();
  for (const port of COMMON_PORTS) {
    const fact = factAt(port);
    if (fact === null) untried.push(port);
    else if (fact.kind === 'free') free.push(port);
    else {
      const key = fact.kind === 'held' ? fact.line.key : fact.kind;
      const known = held.get(key);
      if (known) known.ports.push(port);
      else held.set(key, { key, holder: fact.kind === 'held' ? { kind: 'line', line: fact.line } : { kind: fact.kind }, ports: [port] });
    }
  }
  return { free, untried, held: [...held.values()] };
}

export interface AppRow {
  key: string;
  isMacos: boolean;
  app: string | null;
  /** `null` for macOS, whose services stand together, and for a program without a name of its own. */
  name: string | null;
  tool: PortLine['tool'];
  ports: readonly number[];
  /** `null`: not among the programs that were read. */
  gb: number | null;
}

/** What listens and is no server: one row for each app, the services of macOS as one, the heaviest first. AirPlay stands with the common ports. */
export function appRowsOf(lines: readonly PortLine[], facts: Facts | null): AppRow[] {
  const apps = appPortsOf(lines.filter(({ isAirplay }) => !isAirplay));
  const macosPorts = apps.filter(({ holder }) => holder === 'macos').flatMap(({ ports }) => ports);
  const rows = apps.filter(({ holder }) => holder !== 'macos').map(({ key, app, name, tool, ports }): AppRow => {
    const used = facts?.programs?.find(({ program }) => (app === null ? program.app === null && program.name === name : program.app === app));
    return { key, isMacos: false, app, name, tool, ports, gb: used?.uses.gb ?? null };
  });
  if (macosPorts.length > 0) rows.push({ key: 'macos', isMacos: true, app: null, name: null, tool: 'other', ports: [...new Set(macosPorts)].sort((a, b) => a - b), gb: facts?.system.gb ?? null });
  return rows.sort((a, b) => (b.gb ?? -1) - (a.gb ?? -1) || a.ports[0]! - b.ports[0]!);
}

/** `rows` in the places `keys` had them, so that none moves as an amount changes; a new one stands last. */
export function inPlaces(rows: readonly AppRow[], keys: readonly string[]): AppRow[] {
  const place = new Map(keys.map((key, index) => [key, index]));
  return rows.toSorted((a, b) => (place.get(a.key) ?? keys.length) - (place.get(b.key) ?? keys.length));
}

/** A server that ran since Atlas started and listens no more. */
export interface EndedServer extends Pick<PortLine, 'ports' | 'script' | 'name' | 'tool' | 'folder' | 'startedAtMs'> {
  key: string;
  /** `null` only where a stop was answered on another tab and Rust has not told the server yet. */
  worktreeId: string | null;
  /** The key of its line while it ran, for one that a stop from here ended. */
  lineKey?: string;
  /** It ended between these two, which are one where the end was seen. */
  endedFromMs: number;
  endedToMs: number;
}

export const endedOf = (read: readonly ServerEnded[]): EndedServer[] => read.map(({ ports, script, name, runtime, folder, worktreeId, startedAt, ended }) => {
  const [from, to] = ended.kind === 'at' ? [ended.at, ended.at] : [ended.lastSeenAt, ended.missedAt];
  return {
    key: `ended:${ports.join()}:${startedAt}:${to}`, ports, script, name, tool: runtime ?? 'other', folder: folder.length > 0 ? folder.join('/') : null, worktreeId,
    startedAtMs: startedAt === null ? null : Date.parse(startedAt), endedFromMs: Date.parse(from), endedToMs: Date.parse(to),
  };
});

type Ran = Pick<PortLine, 'ports' | 'startedAtMs'>;
const isSameServer = (a: Ran, b: Ran): boolean =>
  a.startedAtMs !== null && b.startedAtMs !== null && Math.abs(a.startedAtMs - b.startedAtMs) < 2000 && a.ports.some((port) => b.ports.includes(port));

/** `ended` without the server whose running row still says what its stop came to. */
export const withoutThoseShown = (ended: readonly EndedServer[], servers: readonly PortLine[]): EndedServer[] =>
  ended.filter((server) => !servers.some((line) => isSameServer(line, server)));

/** `line` as it stood when a stop from here ended it at `atMs`. */
export const endedHereOf = ({ key, ports, script, name, tool, folder, worktreeId, startedAtMs }: PortLine, atMs: number): EndedServer =>
  ({ key: `here:${key}:${startedAtMs}`, lineKey: key, ports, script, name, tool, folder, worktreeId, startedAtMs, endedFromMs: atMs, endedToMs: atMs });

/** As long as a reading may take to tell of a server that ended. */
const TOLD_WITHIN_MS = 60_000;

/**
 * The newest first, each server once. One this tab saw to its end (`here`) stands as it was, so that nothing
 * moves once Rust tells it too; one known by its answer alone (`answered`) stands until then.
 */
export function endedTogether(read: readonly EndedServer[], here: readonly EndedServer[], answered: readonly EndedServer[], nowMs: number): EndedServer[] {
  const isIn = (list: readonly EndedServer[], server: EndedServer) => list.some((each) => isSameServer(each, server));
  const seen = here.filter((server) => nowMs - server.endedToMs < TOLD_WITHIN_MS || isIn(read, server));
  const told = read.filter((server) => !isIn(seen, server));
  return [...seen, ...answered.filter((server) => !isIn(seen, server) && !isIn(told, server)), ...told].sort((a, b) => b.endedToMs - a.endedToMs);
}

/** The servers that run in the worktree `id`, whoever started them. */
export const serversAt = (servers: readonly PortLine[], id: string): PortLine[] => servers.filter(({ worktreeId }) => worktreeId === id);

export const sessionsAt = (sessions: readonly MonitorSession[], worktreeId: string | null): MonitorSession[] =>
  worktreeId === null ? [] : sessions.filter(({ agent, endedAtMs }) => endedAtMs === null && agent.worktreeIds.includes(worktreeId));

const BYTES_PER_MB = 1024 ** 2;

/** `84 MB`, and from 1,000 MB on `1.0 GB`. */
export function memoryWords(bytes: number): string {
  const megabytes = Math.round(bytes / BYTES_PER_MB);
  return megabytes < 1000 ? `${megabytes} MB` : `${Math.max(1, gigabytes(bytes)).toFixed(1)} GB`;
}

export type Since = { on: 'today' | 'yesterday'; time: string } | { on: 'day'; date: string };

export const timeOf = (atMs: number): string => {
  const at = new Date(atMs);
  return `${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`;
};

export function sinceOf(atMs: number, nowMs: number, locale: string): Since {
  const days = calendarDaysBetween(atMs, nowMs);
  if (days <= 1) return { on: days < 1 ? 'today' : 'yesterday', time: timeOf(atMs) };
  return { on: 'day', date: new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric' }).format(new Date(atMs)) };
}
