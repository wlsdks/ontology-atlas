import { gigabytes, sumOf, type Facts, type MonitorSession, type Uses } from '@/widgets/work-monitor';

import type { SessionGroups } from './glance';

export type Measure = 'cores' | 'gb';

export interface SplitPart {
  /** A session's key, or the group. */
  key: string;
  what: { is: 'session'; session: MonitorSession } | { is: 'quiet' | 'elsewhere' | 'programs' | 'system' | 'unnamed' };
  amount: number;
}

export interface Split {
  total: number;
  used: number;
  /** In the order of the rows: sessions, the quiet ones, other folders, programs, macOS. */
  parts: readonly SplitPart[];
}

/** Who holds what of the cores or the memory: the rows' own amounts. `null` until macOS gives the figure, which its first sample does not for the cores. */
export function splitOf(facts: Facts, { active, quiet }: SessionGroups, measure: Measure): Split | null {
  const { mac } = facts;
  const used = measure === 'cores' ? mac.cpuCores : gigabytes(mac.memoryUsedBytes);
  if (used === null) return null;
  const total = measure === 'cores' ? mac.coreCount : gigabytes(mac.memoryTotalBytes);
  const amountOf = (uses: Uses | null) => uses?.[measure] ?? 0;
  const groupOf = (is: Exclude<SplitPart['what']['is'], 'session'>, rows: readonly (Uses | null)[]): SplitPart => ({ key: is, what: { is }, amount: amountOf(sumOf(rows, facts)) });
  const parts: SplitPart[] = [
    ...active.map(({ session, uses }): SplitPart => ({ key: session.key, what: { is: 'session', session }, amount: amountOf(uses) })),
    groupOf('quiet', quiet.map(({ uses }) => uses)),
    groupOf('elsewhere', facts.agents.map(({ uses }) => uses)),
    groupOf('programs', [...(facts.programs ?? []).map(({ uses }) => uses), facts.rest?.uses ?? null]),
    // Without the names nothing is told apart: what no session holds is one part.
    groupOf(facts.programs === null ? 'unnamed' : 'system', [facts.system]),
  ];
  return { total, used, parts: parts.filter(({ amount }) => amount > 0) };
}

const OWN_HUE_FROM_PX = 17;
const LEAST_PX = 2;

/** One piece of a bar, in px from its left edge. */
export interface BarPart {
  key: string;
  /** With its own hue; `null` for a group. */
  session: MonitorSession | null;
  is: 'sessions' | 'elsewhere' | 'programs' | 'system' | 'unnamed';
  from: number;
  width: number;
}

/** Where each part stands in a track `width` wide: a session too small to see stands with the others, unless it is `chosen`. */
export function barPartsOf({ total, parts }: Split, width: number, chosen: string | null): BarPart[] {
  const wideOf = (amount: number) => (amount / total) * width;
  const drawn: Omit<BarPart, 'from'>[] = [];
  let small = 0;
  for (const { key, what, amount } of parts) {
    if (what.is === 'session' && (key === chosen || wideOf(amount) >= OWN_HUE_FROM_PX)) drawn.push({ key, session: what.session, is: 'sessions', width: wideOf(amount) });
    else if (what.is === 'session' || what.is === 'quiet') small += wideOf(amount);
  }
  if (small > 0) drawn.push({ key: 'sessions', session: null, is: 'sessions', width: small });
  for (const { key, what, amount } of parts) if (what.is !== 'session' && what.is !== 'quiet') drawn.push({ key, session: null, is: what.is, width: wideOf(amount) });
  let from = 0;
  return drawn.map((part) => {
    const placed = { ...part, from, width: Math.max(LEAST_PX, Math.min(part.width, width - from)) };
    from += part.width;
    return placed;
  });
}
