import type { DayAgent, WorkDay, WorkWeek, WorkYear } from "../../src/shared/contract/agent-harness";

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const WEEKS = 53;
/** A Monday, so the last week and the last column of the grid hold this day alone. */
export const TODAY = "2026-12-28";

const dayBefore = (days: number) => new Date(Date.parse(`${TODAY}T00:00:00Z`) - days * DAY_MS).toISOString().slice(0, 10);

/** The days so far of week `index` of 53, from its Monday. */
const weekDates = (index: number) => Array.from({ length: 7 }, (_, day) => dayBefore((WEEKS - 1 - index) * 7 - day)).filter((date) => date <= TODAY);

const agentsOf = (counts: Partial<Record<DayAgent["agent"], number>>) => (Object.entries(counts) as [DayAgent["agent"], number][]).flatMap(([agent, commits]) => (commits > 0 ? [{ agent, commits }] : []));

const EMPTY: WorkYear = {
  firstDate: weekDates(0)[0]!,
  lastDate: TODAY,
  days: [],
  weeks: Array.from({ length: WEEKS }, (_, index) => ({ firstDate: weekDates(index)[0]!, lastDate: dayBefore((WEEKS - 1 - index) * 7 - 6), commits: null, sessions: null, project: null })),
  sessionsFromDate: null,
  sessionsCheckedAt: null,
  commitGaps: [],
  sessionGaps: [],
};

/** A made-up year: a slow first half, a break in June, and more each week from July on. Conversations are known since July.
 * Claude on every day of it, Codex on some since then and Cursor on a few; now and then one commit names two. */
function fullYear(): WorkYear {
  const FIRST_WEEK = 16;
  const SESSIONS_FROM = 27;
  const days: WorkDay[] = [];
  const weeks = EMPTY.weeks.map((week, index): WorkWeek => {
    const age = index - FIRST_WEEK;
    const worked = weekDates(index).flatMap((date, day): WorkDay[] => {
      const beat = (index * 7 + day * 5) % 11;
      const rests = age < 0 || (index < SESSIONS_FROM ? beat > 3 : beat > 8);
      const commits = 2 + beat * 3 + Math.max(0, index - 29) * (4 + day);
      const codex = index >= SESSIONS_FROM && beat % 3 === 1 ? Math.ceil(commits / 3) : 0;
      const cursor = beat === 7 && index % 4 === 0 ? 2 : 0;
      const agents = agentsOf({ claude: commits - codex - cursor + (codex > 2 ? 1 : 0), codex, cursor });
      return rests && date !== TODAY ? [] : [{ date, commits, agents, sessions: index < SESSIONS_FROM ? 0 : 1 + (beat % 4) }];
    });
    days.push(...worked);
    // The last week is one day old, so its counts are small; what stands in the project does not shrink.
    const grown = index === WEEKS - 1 ? 2 : Math.max(0, index - SESSIONS_FROM);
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
              timedSessions: worked.reduce((sum, day) => sum + day.sessions, 0),
              sessionsJudged: 10,
              sessionsWithoutHabit: 6,
            },
      project: age < 0 ? null : { conceptDocuments: 24 + Math.min(age, 35) * 2, agentGuides: 9 + Math.min(age, 35) },
    };
  });
  return { ...EMPTY, days, weeks, sessionsFromDate: weekDates(SESSIONS_FROM)[0]!, sessionsCheckedAt: `${TODAY}T01:00:00.000Z` };
}

/** Two days so far, on a computer where Improve is off. */
const SPARSE: WorkYear = {
  ...EMPTY,
  days: [
    { date: dayBefore(3), commits: 4, agents: agentsOf({ claude: 4 }), sessions: 0 },
    { date: dayBefore(0), commits: 1, agents: agentsOf({ claude: 1 }), sessions: 0 },
  ],
  weeks: EMPTY.weeks.map((week, index) => ({
    ...week,
    commits: index === WEEKS - 1 ? { commits: 1, days: 1, parts: 1 } : index === WEEKS - 2 ? { commits: 4, days: 1, parts: 3 } : { commits: 0, days: 0, parts: 0 },
    project: { conceptDocuments: 6, agentGuides: 0 },
  })),
  sessionGaps: ["checks-off", "never-checked"],
};

/** `full` a year of record, `sparse` a first week, `gitOnly` a year without conversations, `tooSlow` one whose Git
 * read broke off, `empty` nothing that could be counted, `noDay` commits told and
 * no agent in them. */
export const WORK_YEARS = {
  full: fullYear(),
  sparse: SPARSE,
  gitOnly: { ...fullYear(), weeks: fullYear().weeks.map((week) => ({ ...week, sessions: null })), sessionsFromDate: null, sessionsCheckedAt: null, sessionGaps: ["never-checked"] },
  tooSlow: { ...EMPTY, days: fullYear().days.flatMap((day) => (day.sessions > 0 ? [{ ...day, commits: 0, agents: [] }] : [])), weeks: fullYear().weeks.map((week) => ({ ...week, commits: null, project: null })), sessionsFromDate: fullYear().sessionsFromDate, sessionsCheckedAt: fullYear().sessionsCheckedAt, commitGaps: ["too-slow"] },
  empty: { ...EMPTY, commitGaps: ["no-person"], sessionGaps: ["never-checked"] },
  noDay: { ...EMPTY, weeks: EMPTY.weeks.map((week) => ({ ...week, commits: { commits: 0, days: 0, parts: 0 }, project: { conceptDocuments: 6, agentGuides: 0 } })), sessionGaps: ["unsupported"] },
} satisfies Record<string, WorkYear>;

export type WorkYearName = keyof typeof WORK_YEARS;

/** The year `UI_LOOK_WORK_YEAR` names, else a full one; `failed` and `reading` are the reads that tell none. */
export function answerWorkYear() {
  const name = process.env.UI_LOOK_WORK_YEAR || "full";
  if (name === "failed") return { refused: { code: "vault-unreadable", class: "outside", retry: { kind: "ask" } } } as const;
  if (name === "reading") return new Promise<WorkYear>(() => {});
  if (!Object.hasOwn(WORK_YEARS, name)) throw new Error(`UI_LOOK_WORK_YEAR=${name}: use ${Object.keys(WORK_YEARS).join(", ")}, failed or reading`);
  return WORK_YEARS[name as WorkYearName];
}
