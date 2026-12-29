import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';
import { leadOf, shareOf, sumOf, type Facts, type SessionFacts } from '@/widgets/work-monitor';

import { reachAfter } from './reach';

const QUIET_AFTER_MS = 10 * 60_000;
/** The scale comes down only after this long. */
const HOLD_MS = 60_000;
/** Another leads only after this many readings, so the answer does not jump with every one. */
const READINGS_TO_LEAD = 3;
/** One quiet session keeps its row: folded, it would take as much room. */
const FOLDED_FROM = 2;

export interface SessionGroups {
  active: readonly SessionFacts[];
  /** Said to be quiet for ten minutes, with nothing left running: one row together. */
  quiet: readonly SessionFacts[];
}

export function sessionGroupsOf(sessions: readonly SessionFacts[], nowMs: number): SessionGroups {
  const isQuiet = ({ commands, quietSinceMs }: SessionFacts) => commands.length === 0 && quietSinceMs !== null && nowMs - quietSinceMs >= QUIET_AFTER_MS;
  const quiet = sessions.filter(isQuiet);
  return quiet.length < FOLDED_FROM ? { active: sessions, quiet: [] } : { active: sessions.filter((each) => !isQuiet(each)), quiet };
}

/** How many programs have a row of their own before the others are one. */
export const programRoom = (sessions: number): number => (sessions === 0 ? 10 : sessions <= 2 ? 7 : 5);

/** Who stands keeps its place until it is clearly out of the heaviest `room`; who comes takes the place that came free. */
const CLEARLY_OUT = 3;
export function orderAfter(before: readonly string[], ranked: readonly string[], room: number): readonly string[] {
  const stays = new Set(ranked.slice(0, room + CLEARLY_OUT));
  const kept = before.slice(0, room).map((key) => (stays.has(key) ? key : null));
  const standing = new Set(kept);
  const waiting = ranked.filter((key) => !standing.has(key));
  const filled = kept.map((key) => key ?? waiting.shift()).filter((key) => key !== undefined);
  return [...filled, ...waiting.slice(0, Math.max(0, room - filled.length))];
}

/** What the page holds from reading to reading, so that no row jumps with each. */
export interface Held {
  sample: LoadRead | null;
  facts: Facts | null;
  isWhole: boolean;
  room: number;
  /** The programs with a row of their own, and the others Rust named. */
  standing: readonly string[];
  others: readonly string[];
  lead: string | null;
  challenger: { key: string; readings: number } | null;
  peaks: readonly { atMs: number; share: number }[];
  /** The share of this computer at which a row's bar is full, for the cores as for the memory. */
  reach: number;
}

export const NOTHING_HELD: Held = { sample: null, facts: null, isWhole: false, room: 0, standing: [], others: [], lead: null, challenger: null, peaks: [], reach: 0 };

function leadAfter({ lead, challenger }: Held, facts: Facts): Pick<Held, 'lead' | 'challenger'> {
  const { heaviest } = facts;
  const isThere = facts.sessions.some(({ session }) => leadOf.session(session.key) === lead) || facts.agents.some(({ key }) => leadOf.agent(key) === lead) || (facts.programs ?? []).some(({ key }) => leadOf.program(key) === lead);
  if (heaviest === null || heaviest === lead) return { lead: heaviest === null && !isThere ? null : lead, challenger: null };
  if (lead === null || !isThere) return { lead: heaviest, challenger: null };
  const readings = challenger?.key === heaviest ? challenger.readings + 1 : 1;
  return readings >= READINGS_TO_LEAD ? { lead: heaviest, challenger: null } : { lead, challenger: { key: heaviest, readings } };
}

/** What stands after a reading, or `before` itself where nothing changed. */
export function holdGlance(before: Held, sample: LoadRead, facts: Facts, nowMs: number): Held {
  const room = programRoom(facts.sessions.length);
  if (facts === before.facts && room === before.room) return before;
  // The first reading has no CPU figures, so its order is not the one to keep.
  const base = facts.isWhole && !before.isWhole ? { ...before, standing: [], others: [], lead: null } : before;
  const led = facts.isWhole && sample !== before.sample ? leadAfter(base, facts) : { lead: base.lead, challenger: base.challenger };
  const ranked = (facts.programs ?? []).map(({ key }) => key);
  const standing = orderAfter(base.standing, ranked, room);
  const beside = ranked.filter((key) => !standing.includes(key));
  const others = [...base.others.filter((key) => beside.includes(key)), ...beside.filter((key) => !base.others.includes(key))];

  const usesOfKey = new Map((facts.programs ?? []).map(({ key, uses }) => [key, uses]));
  const together = sumOf([...others.map((key) => usesOfKey.get(key) ?? null), facts.rest?.uses ?? null], facts);
  const rows = [...facts.sessions.map(({ uses }) => uses), ...facts.agents.map(({ uses }) => uses), ...standing.map((key) => usesOfKey.get(key) ?? null), together, facts.system];
  const share = Math.max(0, ...rows.flatMap((uses) => (uses === null ? [] : [shareOf(uses)])));
  const peaks = [...base.peaks.filter(({ atMs }) => nowMs - atMs < HOLD_MS), { atMs: nowMs, share }];
  return { ...led, sample, facts, isWhole: before.isWhole || facts.isWhole, room, standing, others, peaks, reach: reachAfter(base.reach, peaks.map((peak) => peak.share)) };
}
