import type { PortTried } from '@/shared/lib/work-status/tauri-work-status';
import { calendarDaysBetween } from '@/shared/lib/locale-text/calendar-days';
import { appPortsOf, type PortLine } from '@/widgets/work-monitor';

/** The ports most development servers and databases start on. */
export const COMMON_PORTS = [3000, 4000, 5000, 5173, 5432, 7000, 8000, 8080] as const;
const HIGHEST_PORT = 65_535;

/** `null` while the text is no port's number. */
export function portOf(text: string): number | null {
  const port = /^\d{1,5}$/.test(text) ? Number(text) : 0;
  return port >= 1 && port <= HIGHEST_PORT ? port : null;
}

/** Who has a port: a program the reading names, else what trying the port told; `null` until it was tried. */
export type PortFact = { kind: 'held'; line: PortLine } | { kind: PortTried['state'] } | null;

export function factOf(port: number, lines: readonly PortLine[], tried: ReadonlyMap<number, PortTried['state']>): PortFact {
  const line = lines.find((each) => each.ports.includes(port));
  if (line) return { kind: 'held', line };
  const state = tried.get(port);
  return state ? { kind: state } : null;
}

/** Sessions by number, then the rest by how long they have run, the longest first. */
export const inTabOrder = (servers: readonly PortLine[]): PortLine[] =>
  [...servers].sort((a, b) => (a.session?.number ?? Infinity) - (b.session?.number ?? Infinity) || (a.startedAtMs ?? Infinity) - (b.startedAtMs ?? Infinity) || a.ports[0]! - b.ports[0]!);

export interface AppGroup {
  key: string;
  isMacos: boolean;
  app: string | null;
  /** `null` for macOS, whose services stand together. */
  name: string | null;
  ports: readonly { port: number; of: string | null }[];
}

/** One group for each app, those of macOS as one. */
export function appGroupsOf(lines: readonly PortLine[]): AppGroup[] {
  const groups: AppGroup[] = [];
  const macos: { port: number; of: string | null }[] = [];
  for (const { key, holder, app, name, ports } of appPortsOf(lines)) {
    const each = ports.map((port) => ({ port, of: name }));
    if (holder === 'macos') macos.push(...each);
    else groups.push({ key, isMacos: false, app, name, ports: each });
  }
  if (macos.length > 0) groups.unshift({ key: 'macos', isMacos: true, app: null, name: null, ports: macos.sort((a, b) => a.port - b.port) });
  return groups;
}

/** `wide` things, then `slim` ones on a row of their own where there is one, each row as full as it can be. */
export function packedRows<W, S>(wide: { items: readonly W[]; width: number }, slim: { items: readonly S[]; width: number }, box: { width: number; gap: number; rows: number }): { wide: W[]; slim: S[] }[] {
  const fit = (room: number, width: number) => Math.max(0, Math.floor((room + box.gap) / (width + box.gap)));
  const inARow = fit(box.width, wide.width);
  // One row for both keeps room for a slim one; with more, the last is theirs.
  const hasRowOfTheirs = box.rows > 1 && slim.items.length > 0;
  const wideRows = hasRowOfTheirs ? box.rows - 1 : 1;
  const inTheirRow = !hasRowOfTheirs && slim.items.length > 0 ? fit(box.width - slim.width - box.gap, wide.width) : inARow;
  const shown = wide.items.slice(0, hasRowOfTheirs ? wideRows * inARow : inTheirRow);
  const rows: { wide: W[]; slim: S[] }[] = [];
  for (let at = 0; at < shown.length; at += inARow) rows.push({ wide: shown.slice(at, at + inARow), slim: [] });
  if (hasRowOfTheirs || rows.length === 0) rows.push({ wide: [], slim: [] });
  const last = rows.at(-1)!;
  last.slim = slim.items.slice(0, fit(box.width - last.wide.length * (wide.width + box.gap), slim.width));
  return rows.filter((row) => row.wide.length + row.slim.length > 0);
}

/** Rows of at most `most`, as even as they can be, so that every row fills the width. */
export function evenRows<T>(all: readonly T[], most: number): T[][] {
  const count = Math.ceil(all.length / most);
  const rows: T[][] = [];
  for (let at = 0, left = count; left > 0; left -= 1) {
    const size = Math.ceil((all.length - at) / left);
    rows.push(all.slice(at, at + size));
    at += size;
  }
  return rows;
}

const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;

/** The share of the last 24 hours between `atMs` and now. */
export const shareOfDay = (atMs: number, nowMs: number): number => Math.min(1, Math.max(0, (nowMs - atMs) / DAY_MS));

/** The hours of the clock that stand over the rows; one too near an end would lie on its word. */
export function hourMarksOf(nowMs: number): { hour: number; share: number }[] {
  const marks: { hour: number; share: number }[] = [];
  for (const daysAgo of [1, 0]) {
    for (const hour of [0, 6, 12, 18]) {
      const at = new Date(nowMs);
      at.setDate(at.getDate() - daysAgo);
      at.setHours(hour, 0, 0, 0);
      const ago = nowMs - at.getTime();
      if (ago >= 1.5 * HOUR_MS && ago <= DAY_MS - HOUR_MS) marks.push({ hour, share: ago / DAY_MS });
    }
  }
  return marks;
}

export type Since = { on: 'today' | 'yesterday'; time: string } | { on: 'day'; date: string };

export function sinceOf(atMs: number, nowMs: number, locale: string): Since {
  const days = calendarDaysBetween(atMs, nowMs);
  const at = new Date(atMs);
  if (days <= 1) return { on: days < 1 ? 'today' : 'yesterday', time: `${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}` };
  return { on: 'day', date: new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric' }).format(at) };
}
