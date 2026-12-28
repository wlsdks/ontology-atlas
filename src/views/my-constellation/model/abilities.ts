import type { WorkWeek, WorkYear } from '@/shared/contract/agent-harness';

/** In the order they stand round the shape, clockwise from its top. */
export const ABILITY_IDS = ['splitting', 'reaching', 'teaching', 'fewWords', 'growing', 'longRuns'] as const;
export type AbilityId = (typeof ABILITY_IDS)[number];

export interface Ability {
  id: AbilityId;
  first: number;
  best: number;
  /** How many times the first record the best one is, 1 at least. */
  ratio: number;
  /** From the middle of the shape, 0, to its rim, 1. */
  distance: number;
}

const HOUR_MS = 3_600_000;
/** A week with fewer days of record is too thin to measure the later ones by. */
export const BASELINE_DAYS = 3;
/** Under this many typed messages one busy conversation would make the week's figure. */
const FEWEST_MESSAGES = 5;
/** Where the first record stands, so a best that never moved still draws a shape. */
export const FIRST_DISTANCE = 0.32;
/** The rim is at least this many times the first record, so a small gain does not reach it. */
const RIM_RATIO_AT_LEAST = 8;

/** `null` where the source of a figure does not tell the week. */
type WeekFigure = number | null;

const ofSessions = (read: (week: NonNullable<WorkWeek['sessions']>) => number) => ({ sessions }: WorkWeek): WeekFigure =>
  sessions && read(sessions);

const FIGURE_OF: Record<AbilityId, (week: WorkWeek) => WeekFigure> = {
  splitting: ofSessions((week) => week.subagentRuns),
  reaching: ({ commits }) => commits && commits.parts,
  teaching: ({ project }) => project && project.agentGuides,
  fewWords: ({ sessions }) => (sessions && sessions.typedMessages >= FEWEST_MESSAGES ? sessions.mainToolCalls / sessions.typedMessages : null),
  growing: ({ project }) => project && project.conceptDocuments,
  longRuns: ({ sessions }) => (sessions && sessions.timedSessions > 0 ? sessions.longestSessionTurnMs / HOUR_MS : null),
};

const FROM_CONVERSATIONS: readonly AbilityId[] = ['splitting', 'fewWords', 'longRuns'];

/** The first of the `mayBegin` weeks with something counted, and the greatest figure from there on. */
function firstAndBest(figures: readonly WeekFigure[], mayBegin: readonly boolean[]): { first: number; best: number } | null {
  const start = figures.findIndex((figure, week) => mayBegin[week] && figure !== null && figure > 0);
  if (start < 0) return null;
  const from = figures.slice(start).filter((figure) => figure !== null);
  return { first: from[0]!, best: Math.max(...from) };
}

/** The abilities the year can tell; one without a source or a first record is left out. */
export function abilitiesOf({ weeks, days, sessionsFromDate }: WorkYear): Ability[] {
  // Days of any record: one long conversation counts on the day it began alone.
  const isFullEnough = weeks.map((week) => days.filter(({ date }) => date >= week.firstDate && date <= week.lastDate).length >= BASELINE_DAYS);
  // Improve forgets conversations one by one, so the week its record begins in shrinks while the person rests.
  const isWhole = weeks.map((week, index) => isFullEnough[index]! && week.firstDate >= (sessionsFromDate ?? ''));
  // Where most conversations tell no time, the longest of the rest is no first record.
  const isTimed = weeks.map(({ sessions }) => sessions !== null && sessions.timedSessions * 2 > sessions.sessions);
  const told = ABILITY_IDS.flatMap((id) => {
    const figures = weeks.map(FIGURE_OF[id]);
    const mayBegin = (enough: readonly boolean[]) => (id === 'longRuns' ? enough.map((is, week) => is && isTimed[week]!) : enough);
    const record = (FROM_CONVERSATIONS.includes(id) ? firstAndBest(figures, mayBegin(isWhole)) : null) ?? firstAndBest(figures, mayBegin(isFullEnough));
    return record ? [{ id, ...record, ratio: record.best / record.first }] : [];
  });
  const rim = Math.max(RIM_RATIO_AT_LEAST, ...told.map(({ ratio }) => ratio));
  return told.map((ability) => ({ ...ability, distance: Math.min(1, FIRST_DISTANCE + ((1 - FIRST_DISTANCE) * Math.log2(ability.ratio)) / Math.log2(rim)) }));
}
