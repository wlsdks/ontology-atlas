import type { LoadRead, PortRow } from '@/shared/lib/work-status/tauri-work-status';

import type { Monitor, MonitorSession, SessionHue } from '../../model/monitor-view';
import { withoutNames } from '../../model/use-worktree-load';

/** macOS counts memory in binary gigabytes, so a 64 GB Mac reads 64. */
const BYTES_PER_GB = 1024 ** 3;
const GB_PER_CELL = 4;
/** Samples come every five seconds: one older than this is from before the page was hidden, or later ones were late. */
export const STALE_AFTER_MS = 15_000;

export interface MeterPart {
  key: string;
  /** Percent of the whole meter. */
  from: number;
  width: number;
  /** `undefined`: programs outside every session. */
  hue: SessionHue | undefined;
}

export interface Figure {
  kind: 'figure';
  used: string;
  total: number;
  cells: number;
  parts: readonly MeterPart[];
  over: boolean;
  /** When it was sampled, only once it is old enough to say so; it is then drawn dim. */
  staleSinceMs: number | null;
}

/** `reading`: the label alone, until a figure is known. */
export type Vital = Figure | { kind: 'reading' | 'off' | 'unread' };

export type PortsVital =
  | { kind: 'ports'; held: readonly number[] }
  /** No session holds one: how many listen on this computer. */
  | { kind: 'count'; count: number }
  | { kind: 'reading' | 'off' | 'unread' };

export interface Vitals {
  cpu: Vital;
  memory: Vital;
  ports: PortsVital;
}

/** The last sample that carried each figure, with when it came, so a figure outlives a hidden page. */
export interface HeldSamples {
  latest: { sample: LoadRead; atMs: number } | null;
  /** The first sample after the page was hidden carries no cores. Held for its cores alone, so without ports or outside names. */
  withCores: { sample: LoadRead; atMs: number } | null;
}

export const NO_SAMPLES: HeldSamples = { latest: null, withCores: null };

/** What is held after `sample`, first seen at `nowMs`; itself when nothing changed. */
export function heldSamples(held: HeldSamples, sample: LoadRead | null, nowMs: number): HeldSamples {
  if (sample === null) return held.latest === null ? held : NO_SAMPLES;
  if (held.latest?.sample === sample) return held;
  // Its ports taken away, a sample is still the reading it was.
  const known = sample.mac !== null && held.latest?.sample.mac === sample.mac;
  const latest = { sample, atMs: known ? held.latest!.atMs : nowMs };
  return { latest, withCores: (sample.mac?.cpuCores ?? null) === null ? held.withCores : { ...latest, sample: withoutNames(sample) } };
}

/** Each session's share by number, then what no session holds; nothing under a pixel's worth of the meter. */
function partsOf(sessions: readonly MonitorSession[], used: number, total: number, ofSession: (pid: number) => number): MeterPart[] {
  const parts: MeterPart[] = [];
  let from = 0;
  const add = (key: string, amount: number, hue: SessionHue | undefined) => {
    const width = Math.min(100 - from, (amount / total) * 100);
    if (width < 0.5) return;
    parts.push({ key, from, width, hue });
    from += width;
  };
  let held = 0;
  for (const { key, hue, agent } of sessions) {
    const amount = agent.pid === null ? 0 : Math.min(ofSession(agent.pid), Math.max(0, used - held));
    held += amount;
    add(key, amount, hue);
  }
  add('outside', used - held, undefined);
  return parts;
}

function portsOf(rows: readonly PortRow[] | null | undefined, sessions: readonly MonitorSession[]): PortsVital {
  if (!rows) return { kind: 'unread' };
  const pids = new Set(sessions.map(session => session.agent.pid));
  const held = rows.flatMap(row => (row.holder.kind === 'session' && pids.has(row.holder.pid) ? row.ports : []));
  return held.length > 0
    ? { kind: 'ports', held: [...new Set(held)].sort((a, b) => a - b) }
    : { kind: 'count', count: new Set(rows.flatMap(row => row.ports)).size };
}

/**
 * This computer in the toolbar: a figure only where one was read. Off, not read and not read yet
 * are words, never 0; a figure from before the page was hidden stays with its age, and its ports go.
 */
export function vitalsOf({ load, platform, sessions, nowMs }: Pick<Monitor, 'load' | 'platform' | 'sessions' | 'nowMs'>, held: HeldSamples): Vitals {
  const all = (kind: 'reading' | 'off' | 'unread'): Vitals => ({ cpu: { kind }, memory: { kind }, ports: { kind } });
  if (platform !== 'macos') return all('unread');
  if (load.status === 'off') return all('off');
  if (load.status === 'pending') return all('reading');
  const { latest, withCores } = held;
  const mac = latest?.sample.mac;
  if (load.status !== 'read' || !latest || !mac) return all('unread');

  const stale = (atMs: number) => (nowMs - atMs > STALE_AFTER_MS ? atMs : null);
  const { verdict, cause } = load.judgement;
  const byMemory = cause === 'pressureCritical' || cause === 'pressureHigh';
  const memory: Figure = {
    kind: 'figure',
    used: String(Math.round(mac.memoryUsedBytes / BYTES_PER_GB)),
    total: Math.round(mac.memoryTotalBytes / BYTES_PER_GB),
    cells: Math.max(1, Math.round(mac.memoryTotalBytes / BYTES_PER_GB / GB_PER_CELL)),
    parts: partsOf(sessions, mac.memoryUsedBytes, mac.memoryTotalBytes, pid => latest.sample.sessions[pid]?.memoryBytes ?? 0),
    over: verdict === 'over' && byMemory,
    staleSinceMs: stale(latest.atMs),
  };
  const macWithCores = withCores?.sample.mac;
  const cores = macWithCores?.cpuCores ?? null;
  const cpu: Vital = !withCores || !macWithCores || cores === null
    ? { kind: 'reading' }
    : {
        kind: 'figure',
        used: cores.toFixed(1),
        total: macWithCores.coreCount,
        cells: macWithCores.coreCount,
        parts: partsOf(sessions, cores, macWithCores.coreCount, pid => withCores.sample.sessions[pid]?.cpuCores ?? 0),
        over: verdict === 'over' && !byMemory,
        staleSinceMs: stale(withCores.atMs),
      };
  return { cpu, memory, ports: memory.staleSinceMs === null ? portsOf(latest.sample.ports, sessions) : { kind: 'reading' } };
}
