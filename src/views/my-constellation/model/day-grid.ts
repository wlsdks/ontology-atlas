import type { DayAgent, NamedAgent, WorkDay, WorkYear } from '@/shared/contract/agent-harness';

const DAY_MS = 86_400_000;
export const WEEKDAYS = 7;
export const GRID_WEEKS = 53;

/** 0 is a day without a record; 1 to 4 go by the person's own days. */
export type DayStep = 0 | 1 | 2 | 3 | 4;

export interface GridDay {
  date: string;
  commits: number;
  sessions: number;
  /** One commit may name two of them, so these may add up to more than `commits`. */
  agents: readonly DayAgent[];
  step: DayStep;
  /** The grid is up to six days longer than a year, so its ends may share a month and day. */
  hasTwin: boolean;
}

export interface DayGrid {
  /** From a Monday to today: day `n` stands in column `n / 7`, row `n % 7`. */
  days: GridDay[];
  /** Where a month's name stands: the first column whose Monday is in its first seven days. */
  months: { week: number; date: string }[];
  /** The days drawn with a record. */
  recorded: number;
  /** Every agent named on a drawn day, with how many of those days name it. */
  agents: { agent: NamedAgent; days: number }[];
}

const AGENT_ORDER: readonly NamedAgent[] = ['claude', 'codex', 'cursor', 'copilot', 'gemini'];

const msOf = (date: string) => Date.parse(`${date}T00:00:00Z`);
const dateOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const amountOf = ({ commits, sessions }: Pick<WorkDay, 'commits' | 'sessions'>) => commits + sessions;

/** The 1st, 2nd and 3rd quartile by nearest rank. */
function quartilesOf(amounts: readonly number[]): number[] {
  const sorted = [...amounts].sort((a, b) => a - b);
  return [1, 2, 3].map((quarter) => sorted[Math.ceil((quarter * sorted.length) / 4) - 1] ?? 0);
}

export function dayGridOf(year: Pick<WorkYear, 'lastDate' | 'days'>): DayGrid {
  const today = msOf(year.lastDate);
  const sinceMonday = (new Date(today).getUTCDay() + 6) % WEEKDAYS;
  const start = today - ((GRID_WEEKS - 1) * WEEKDAYS + sinceMonday) * DAY_MS;
  const dates = Array.from({ length: (today - start) / DAY_MS + 1 }, (_, index) => dateOf(start + index * DAY_MS));
  const drawn = new Set(dates);
  const recordOf = new Map(year.days.filter((day) => day.date >= dates[0]! && amountOf(day) > 0).map((day) => [day.date, day]));
  const quartiles = quartilesOf([...recordOf.values()].map(amountOf));
  const days = dates.map((date): GridDay => {
    const { commits = 0, sessions = 0, agents = [] } = recordOf.get(date) ?? {};
    const amount = amountOf({ commits, sessions });
    const hasTwin = [1, -1].some((years) => drawn.has(`${Number(date.slice(0, 4)) + years}${date.slice(4)}`));
    return { date, commits, sessions, agents, hasTwin, step: amount === 0 ? 0 : ((1 + quartiles.filter((quartile) => amount > quartile).length) as DayStep) };
  });
  const months = days.flatMap(({ date }, index) => (index % WEEKDAYS === 0 && Number(date.slice(8)) <= WEEKDAYS ? [{ week: index / WEEKDAYS, date }] : []));
  const daysOf = new Map<NamedAgent, number>();
  for (const { agent } of days.flatMap((day) => day.agents)) daysOf.set(agent, (daysOf.get(agent) ?? 0) + 1);
  const agents = AGENT_ORDER.flatMap((agent) => (daysOf.has(agent) ? [{ agent, days: daysOf.get(agent)! }] : []));
  return { days, months, recorded: recordOf.size, agents };
}

/** The day a key moves to from `index`; `null` for a key that is not the grid's, `index` itself at an edge. */
export function dayAfterKey(key: string, index: number, count: number): number | null {
  const step = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -WEEKDAYS, ArrowRight: WEEKDAYS }[key];
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  if (step === undefined) return null;
  const next = index + step;
  return next >= 0 && next < count ? next : index;
}
