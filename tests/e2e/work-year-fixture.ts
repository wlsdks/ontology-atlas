import type { WorkDay, WorkWeek, WorkYear } from "../../src/shared/contract/agent-harness";

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const WEEKS = 53;
/** A Monday, so the last column of the grid holds this day alone. */
const TODAY = "2026-12-28";

const dayBefore = (days: number) => new Date(Date.parse(`${TODAY}T00:00:00Z`) - days * DAY_MS).toISOString().slice(0, 10);

/** The seven days of week `index` of 53, the last ending today. */
const weekDates = (index: number) => Array.from({ length: 7 }, (_, day) => dayBefore((WEEKS - 1 - index) * 7 + 6 - day));

const EMPTY: WorkYear = {
  firstDate: dayBefore(WEEKS * 7 - 1),
  lastDate: TODAY,
  days: [],
  weeks: Array.from({ length: WEEKS }, (_, index) => ({ firstDate: weekDates(index)[0]!, lastDate: weekDates(index)[6]!, commits: null, sessions: null, project: null })),
  sessionsFromDate: null,
  sessionsCheckedAt: null,
  commitGaps: [],
  sessionGaps: [],
};

/** A made-up year: a slow first half, a break in June, and more each week from July on. Conversations are known since July. */
function fullYear(): WorkYear {
  const FIRST_WEEK = 17;
  const SESSIONS_FROM = 28;
  const days: WorkDay[] = [];
  const weeks = EMPTY.weeks.map((week, index): WorkWeek => {
    const age = index - FIRST_WEEK;
    const worked = weekDates(index).flatMap((date, day): WorkDay[] => {
      const beat = (index * 7 + day * 5) % 11;
      const rests = age < 0 || (index < SESSIONS_FROM ? beat > 3 : beat > 8);
      return rests && date !== TODAY ? [] : [{ date, commits: 2 + beat * 3 + Math.max(0, index - 30) * (4 + day), sessions: index < SESSIONS_FROM ? 0 : 1 + (beat % 4) }];
    });
    days.push(...worked);
    const grown = Math.max(0, index - SESSIONS_FROM);
    return {
      ...week,
      commits: { commits: worked.reduce((sum, day) => sum + day.commits, 0), days: worked.length, parts: worked.length === 0 ? 0 : 140 + grown * 10 },
      sessions:
        index < SESSIONS_FROM
          ? null
          : {
              sessions: worked.reduce((sum, day) => sum + day.sessions, 0),
              days: worked.length,
              typedMessages: 12 + grown,
              mainToolCalls: 540 + grown * 62,
              runToolCalls: grown * 300,
              subagentRuns: 23 + grown * 19,
              teammateRuns: grown,
              turnMs: (20 + grown * 6) * HOUR_MS,
              longestSessionTurnMs: (9 + grown * 0.9) * HOUR_MS,
              sessionsJudged: 10,
              sessionsWithoutHabit: 6,
            },
      project: age < 0 ? null : { conceptDocuments: 24 + age * 2, agentGuides: 9 + age },
    };
  });
  return { ...EMPTY, days, weeks, sessionsFromDate: weekDates(SESSIONS_FROM)[0]!, sessionsCheckedAt: `${TODAY}T01:00:00.000Z` };
}

/** Two days so far, on a computer where Improve is off. */
const SPARSE: WorkYear = {
  ...EMPTY,
  days: [
    { date: dayBefore(3), commits: 4, sessions: 0 },
    { date: dayBefore(0), commits: 1, sessions: 0 },
  ],
  weeks: EMPTY.weeks.map((week, index) => ({
    ...week,
    commits: index === WEEKS - 1 ? { commits: 5, days: 2, parts: 3 } : { commits: 0, days: 0, parts: 0 },
    project: { conceptDocuments: 6, agentGuides: 0 },
  })),
  sessionGaps: ["checks-off"],
};

/** `full` a year of record, `sparse` a first week, `gitOnly` a year without conversations, `empty` nobody's day yet. */
export const WORK_YEARS = {
  full: fullYear(),
  sparse: SPARSE,
  gitOnly: { ...fullYear(), weeks: fullYear().weeks.map((week) => ({ ...week, sessions: null })), sessionsFromDate: null, sessionsCheckedAt: null, sessionGaps: ["never-checked"] },
  empty: { ...EMPTY, commitGaps: ["no-repository"], sessionGaps: ["never-checked"] },
} satisfies Record<string, WorkYear>;

export type WorkYearName = keyof typeof WORK_YEARS;
export const WORK_YEAR_ENV = "UI_LOOK_WORK_YEAR";

/** The year `UI_LOOK_WORK_YEAR` names, else a full one; `failed` and `reading` are the reads that tell none. */
export function answerWorkYear() {
  const name = process.env[WORK_YEAR_ENV] || "full";
  if (name === "failed") return { refused: { code: "vault-unreadable", class: "outside", retry: { kind: "ask" } } } as const;
  if (name === "reading") return new Promise<WorkYear>(() => {});
  if (!Object.hasOwn(WORK_YEARS, name)) throw new Error(`${WORK_YEAR_ENV}=${name}: use ${Object.keys(WORK_YEARS).join(", ")}, failed or reading`);
  return WORK_YEARS[name as WorkYearName];
}
