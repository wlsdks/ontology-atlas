import { compareText } from '@/shared/lib/locale-text/text-order';
import type { LoadRead, OutsideProgram } from '@/shared/lib/work-status/tauri-work-status';
import type { ThisComputer } from '@/shared/lib/work-status/this-computer';
import { gigabytes, type MonitorSession } from '@/widgets/work-monitor';

import { programKey } from './glance';

export type Measure = 'cores' | 'gb';

export interface SplitPart {
  key: string;
  what: { is: 'session'; session: MonitorSession } | { is: 'program'; program: OutsideProgram } | { is: 'elsewhere' | 'programs' | 'system' | 'unnamed' };
  from: number;
  amount: number;
}

export interface Split {
  total: number;
  used: number;
  left: number;
  /** In a fixed order, so that a part never changes its neighbours: sessions, other folders, programs that stand out, the others, macOS. */
  parts: readonly SplitPart[];
}

interface Sums {
  cpuCores: number | null;
  memoryBytes: number;
}

/** Who holds what of the cores or the memory; `null` until macOS gives the figure, which its first sample does not for the cores. */
export function splitOf({ mac, sessions: loads, outsidePrograms }: LoadRead, sessions: readonly MonitorSession[], measure: Measure, standsOut: (key: string, amount: number) => boolean): Split | null {
  const used = mac && (measure === 'cores' ? mac.cpuCores : gigabytes(mac.memoryUsedBytes));
  if (mac === null || used === null) return null;
  const total = measure === 'cores' ? mac.coreCount : gigabytes(mac.memoryTotalBytes);
  const amountOf = ({ cpuCores, memoryBytes }: Sums) => (measure === 'cores' ? (cpuCores ?? 0) : gigabytes(memoryBytes));
  const sumOf = (all: readonly Sums[]) => all.reduce((sum, one) => sum + amountOf(one), 0);
  const programs = outsidePrograms?.programs ?? [];
  const large = programs.filter((program) => standsOut(programKey(program), amountOf(program))).sort((a, b) => compareText(programKey(a), programKey(b)));

  const parts: SplitPart[] = [];
  let room = used;
  const add = (key: string, what: SplitPart['what'], amount: number) => {
    // A part's own figure is counted another way than the computer's, so together they may pass it.
    const held = Math.min(amount, room);
    if (held <= 0) return;
    parts.push({ key, what, from: used - room, amount: held });
    room -= held;
  };
  for (const session of sessions) {
    const load = session.agent.pid === null ? undefined : loads[session.agent.pid];
    if (load) add(session.key, { is: 'session', session }, amountOf(load));
  }
  // Without the names nothing is told apart: what no session holds is one part.
  if (outsidePrograms === null) {
    add('unnamed', { is: 'unnamed' }, room);
    return { total, used, left: Math.max(0, total - used), parts };
  }
  add('elsewhere', { is: 'elsewhere' }, sumOf(outsidePrograms.agents.map(({ load }) => load)));
  for (const program of large) add(`program:${programKey(program)}`, { is: 'program', program }, amountOf(program));
  add('programs', { is: 'programs' }, sumOf([...programs.filter((program) => !large.includes(program)), ...(outsidePrograms.rest ? [outsidePrograms.rest] : [])]));
  add('system', { is: 'system' }, room);
  return { total, used, left: Math.max(0, total - used), parts };
}

/** A first sample has no cores: they begin as one part, by the figure the bar at the foot of the window already says. */
export function withToldCores(sample: LoadRead, told: ThisComputer): LoadRead {
  if (sample.mac === null || typeof told !== 'object' || told.cpuPercent === null) return sample;
  return { ...sample, sessions: {}, outsidePrograms: null, mac: { ...sample.mac, cpuCores: (told.cpuPercent / 100) * sample.mac.coreCount } };
}

/** How far past a limit a width must go before what stands in it changes, so that no name flickers at the limit. */
export const HOLD_PX = 6;

/** How many of `limits`, the narrowest first, `width` has room for. `before` stays until the width is clearly past the limit. */
export function roomFor(width: number, limits: readonly number[], before?: number): number {
  const fits = (slack: number) => limits.filter((limit) => width >= limit + slack).length;
  if (before === undefined) return fits(0);
  return Math.min(Math.max(before, fits(HOLD_PX)), fits(-HOLD_PX));
}

/** Where names under a bar begin, from left to right: each under its part, or right after the name before it. */
export function placesUnder(names: readonly { from: number; width: number }[], gap: number): number[] {
  let end = -Infinity;
  return names.map(({ from, width }) => {
    const at = Math.max(from, end + gap);
    end = at + width;
    return at;
  });
}
