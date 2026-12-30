import type { ServerEnded } from '@/shared/contract/work-status';
import type { PortTried, WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';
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
  /** It ended between these two, which are one where the end was seen. */
  endedFromMs: number;
  endedToMs: number;
}

export const endedOf = (read: readonly ServerEnded[]): EndedServer[] => read.map(({ ports, script, name, runtime, folder, startedAt, ended }) => {
  const [from, to] = ended.kind === 'at' ? [ended.at, ended.at] : [ended.lastSeenAt, ended.missedAt];
  return {
    key: `ended:${ports.join()}:${startedAt}:${to}`, ports, script, name, tool: runtime ?? 'other', folder: folder.length > 0 ? folder.join('/') : null,
    startedAtMs: startedAt === null ? null : Date.parse(startedAt), endedFromMs: Date.parse(from), endedToMs: Date.parse(to),
  };
});

/** `ended` without the server whose running row still says what its stop came to. */
export const withoutThoseShown = (ended: readonly EndedServer[], servers: readonly PortLine[]): EndedServer[] =>
  ended.filter(({ ports, startedAtMs }) => !servers.some((line) => line.startedAtMs !== null && startedAtMs !== null && Math.abs(line.startedAtMs - startedAtMs) < 2000 && line.ports.some((port) => ports.includes(port))));

export const sessionsAt = (sessions: readonly MonitorSession[], worktreeId: string | undefined): MonitorSession[] =>
  worktreeId === undefined ? [] : sessions.filter(({ agent, endedAtMs }) => endedAtMs === null && agent.worktreeIds.includes(worktreeId));

/** The worktree that `folder`, one or two names of a path, begins at; `null` where its name tells none or more than one. */
export function worktreeOf(folder: string | null, worktrees: readonly WorktreeRow[]): WorktreeRow | null {
  const name = folder?.split('/')[0];
  const named = worktrees.filter(({ path }) => path.split('/').at(-1) === name);
  return named.length === 1 ? named[0]! : null;
}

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
