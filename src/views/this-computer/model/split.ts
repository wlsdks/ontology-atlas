import { gigabytes, sumOf, type Facts, type MonitorSession, type Uses } from '@/widgets/work-monitor';

import type { SessionGroups } from './glance';

export type Measure = 'cores' | 'gb';

export interface SplitPart {
  /** What a row under the bars lights up here: a session's key, or the group. */
  key: string;
  what: { is: 'session'; session: MonitorSession } | { is: 'quiet' | 'elsewhere' | 'programs' | 'system' | 'unnamed' };
  amount: number;
}

export interface Split {
  total: number;
  used: number;
  left: number;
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
  return { total, used, left: Math.max(0, total - used), parts: parts.filter(({ amount }) => amount > 0) };
}

/** How far past a limit a width must go before what stands in it changes, so that no name flickers at the limit. */
export const HOLD_PX = 6;

/** How many of `limits`, the narrowest first, `width` has room for. `before` stays until the width is clearly past the limit. */
export function roomFor(width: number, limits: readonly number[], before?: number): number {
  const fits = (slack: number) => limits.filter((limit) => width >= limit + slack).length;
  if (before === undefined) return fits(0);
  return Math.min(Math.max(before, fits(HOLD_PX)), fits(-HOLD_PX));
}
