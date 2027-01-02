import type { LoadRead } from '@/shared/lib/work-status/tauri-work-status';
import { factsOf, NO_CHECKS, sumOf, type CheckRecord, type Facts, type MonitorSession, type SessionFacts } from '@/widgets/work-monitor';

import { BOX_PADDING, STRIP } from './heights';

const QUIET_AFTER_MS = 10 * 60_000;
/** One quiet session keeps its row: folded, it would take as much room. */
const FOLDED_FROM = 2;

export interface SessionGroups {
  active: readonly SessionFacts[];
  /** Said to be quiet for ten minutes, with nothing left running: one row together. */
  quiet: readonly SessionFacts[];
}

/** Neither `chosen` folds nor a session whose check runs or waits for its turn, however long it is silent. */
export function sessionGroupsOf(sessions: readonly SessionFacts[], nowMs: number, chosen: string | null = null, checks: CheckRecord = NO_CHECKS): SessionGroups {
  const isQuiet = ({ session, commands, quietSinceMs }: SessionFacts) => session.key !== chosen && commands.length === 0 && (checks.get(session.key)?.running.length ?? 0) === 0 && quietSinceMs !== null && nowMs - quietSinceMs >= QUIET_AFTER_MS;
  const quiet = sessions.filter(isQuiet);
  return quiet.length < FOLDED_FROM ? { active: sessions, quiet: [] } : { active: sessions.filter((each) => !isQuiet(each)), quiet };
}

const UNREAD: LoadRead = { status: 'read', sessions: {}, ports: null, outsidePrograms: null, weights: [], mac: { cpuCores: null, coreCount: 1, memoryUsedBytes: 0, memoryTotalBytes: 1, pressure: 'normal', gpuPercent: null, loadAverage1: null } };

/** What is known of the sessions while nothing of their use is read. */
export const sessionsAlone = (sessions: readonly MonitorSession[]): readonly SessionFacts[] => factsOf(UNREAD, sessions)?.sessions ?? [];

const ENDED_AT_MOST = 5;
export const ENDED_ROW_AT_LEAST = 40;
/** Those that ended lately, as long as the page holds them, the last first. */
export const endedLately = (sessions: readonly MonitorSession[]): readonly MonitorSession[] =>
  sessions.filter(({ endedAtMs }) => endedAtMs !== null).sort((a, b) => b.endedAtMs! - a.endedAtMs!).slice(0, ENDED_AT_MOST);

const PROGRAMS_AT_LEAST = 5;
const SESSION_AT_MOST = 56;
const OTHER_AT_MOST = 45;
/** The box over the rows, and what each group has beside them: its strip, and the room over its first and under its last. */
export const OVER_THE_ROWS = 192;
const besideRows = (end: keyof typeof STRIP) => STRIP[end] + 2 * BOX_PADDING;

/** How many programs have a row of their own before the others are one: as many as fit a list `height` high, whose strips had their room first. */
export function programRoom(height: number, sessions: number, agents: number): number {
  const over = OVER_THE_ROWS + besideRows('most') * (agents > 0 ? 3 : 2) + Math.max(1, sessions) * SESSION_AT_MOST + agents * OTHER_AT_MOST;
  // macOS and the others together have a row too.
  return Math.max(PROGRAMS_AT_LEAST, Math.floor((height - over) / OTHER_AT_MOST) - 2);
}

/** A session's row that says what it last did: itself, a line for each deed, and the room under them. */
export const DEED_ROW = { head: 56, line: 24, foot: 8, most: 3 };
/** How many deeds each of `telling` rows has room for in a list `height` high that holds no other rows but `plain` ones and those of `ended` sessions. */
export function deedRoom(height: number, telling: number, plain: number, ended: number): number {
  const under = ended === 0 ? 0 : besideRows('least') + ended * ENDED_ROW_AT_LEAST;
  const each = (height - OVER_THE_ROWS - besideRows('least') - under - plain * DEED_ROW.head) / Math.max(1, telling);
  return Math.min(DEED_ROW.most, Math.max(0, Math.floor((each - DEED_ROW.head - DEED_ROW.foot) / DEED_ROW.line)));
}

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

/** macOS among the keys of the programs. */
export const SYSTEM = '|system';

/** What the page holds from reading to reading, so that no row jumps with each. */
export interface Held {
  facts: Facts | null;
  isWhole: boolean;
  room: number;
  /** The programs with a row of their own, and the others Rust named. */
  standing: readonly string[];
  others: readonly string[];
}

export const NOTHING_HELD: Held = { facts: null, isWhole: false, room: 0, standing: [], others: [] };

/** What stands after a reading, or `before` itself where nothing changed. */
export function holdGlance(before: Held, facts: Facts, room: number): Held {
  if (facts === before.facts && room === before.room) return before;
  // The first reading has no CPU figures, so its order is not the one to keep.
  const base = facts.isWhole && !before.isWhole ? { ...before, standing: [], others: [] } : before;
  const ranked = (facts.programs ?? []).map(({ key }) => key);
  const standing = orderAfter(base.standing, ranked, room);
  const beside = ranked.filter((key) => !standing.includes(key));
  const others = [...base.others.filter((key) => beside.includes(key)), ...beside.filter((key) => !base.others.includes(key))];
  return { facts, isWhole: before.isWhole || facts.isWhole, room, standing, others };
}

/** The most memory one row of the two sunk boxes holds: the scale of all their bars. */
export function heaviestGb(facts: Facts, held: Held): number {
  const together = sumOf([...(facts.programs ?? []).filter(({ key }) => !held.standing.includes(key)).map(({ uses }) => uses), facts.rest?.uses ?? null], facts);
  return Math.max(0.1, facts.system.gb, together.gb, ...facts.agents.map(({ uses }) => uses.gb), ...(facts.programs ?? []).map(({ uses }) => uses.gb));
}
