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

/** A figure of one week and the days of record behind it; `null` where its source does not tell the week. */
type WeekFigure = { value: number; days: number } | null;

const ofSessions = (read: (week: NonNullable<WorkWeek['sessions']>) => number) => ({ sessions }: WorkWeek): WeekFigure =>
  sessions && { value: read(sessions), days: sessions.days };

/** The project's counts are of what stands in it, so the days of record are the person's of any kind. */
const ofProject = (read: (week: NonNullable<WorkWeek['project']>) => number | null) => ({ project }: WorkWeek, personDays: number): WeekFigure => {
  const value = project && read(project);
  return value === null ? null : { value, days: personDays };
};

const FIGURE_OF: Record<AbilityId, (week: WorkWeek, personDays: number) => WeekFigure> = {
  splitting: ofSessions((week) => week.subagentRuns),
  reaching: ({ commits }) => commits && { value: commits.parts, days: commits.days },
  teaching: ofProject((week) => week.agentGuides),
  fewWords: ({ sessions }) => (sessions && sessions.typedMessages >= FEWEST_MESSAGES ? { value: sessions.mainToolCalls / sessions.typedMessages, days: sessions.days } : null),
  growing: ofProject((week) => week.conceptDocuments),
  longRuns: ofSessions((week) => week.longestSessionTurnMs / HOUR_MS),
};

/** The first week with enough days of record and something counted, and the greatest from there on. */
function firstAndBest(figures: readonly WeekFigure[]): { first: number; best: number } | null {
  const start = figures.findIndex((figure) => figure !== null && figure.days >= BASELINE_DAYS && figure.value > 0);
  if (start < 0) return null;
  const from = figures.slice(start).flatMap((figure) => (figure ? [figure.value] : []));
  return { first: from[0]!, best: Math.max(...from) };
}

/** The abilities the year can tell; one without a source or a first record is left out. */
export function abilitiesOf(year: WorkYear): Ability[] {
  const personDays = year.weeks.map((week) => year.days.filter(({ date }) => date >= week.firstDate && date <= week.lastDate).length);
  const told = ABILITY_IDS.flatMap((id) => {
    const record = firstAndBest(year.weeks.map((week, index) => FIGURE_OF[id](week, personDays[index]!)));
    return record ? [{ id, ...record, ratio: record.best / record.first }] : [];
  });
  const rim = Math.max(RIM_RATIO_AT_LEAST, ...told.map(({ ratio }) => ratio));
  return told.map((ability) => ({ ...ability, distance: Math.min(1, FIRST_DISTANCE + ((1 - FIRST_DISTANCE) * Math.log2(ability.ratio)) / Math.log2(rim)) }));
}
