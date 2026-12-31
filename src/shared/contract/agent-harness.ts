// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p agent-harness --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** The days and weeks of a year one person worked with agents in the open project, and what could not be counted. */
    agent_work_year: { kind: 'fetch'; input: AgentWorkYearInput; output: WorkYear; code: 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** The days that a year still being read has met, or null while no such read has met one. */
    agent_work_year_so_far: { kind: 'fetch'; input: AgentWorkYearSoFarInput; output: DaysSoFar | null; code: 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
  }
}

export type AgentWorkYearInput = { vaultPath: AskedVault,
/**
 * The offsets the reader's clock has had, the oldest first: they say which day a moment was.
 */
zone: Array<ZoneOffset>, };

export type AgentWorkYearSoFarInput = { vaultPath: AskedVault, };

/**
 * The vault a caller names. It is opened only once it is granted, which is asked when a read runs and
 * never while the input decodes: decoding runs on the main thread, where a folder on a drive that
 * does not answer would freeze the window.
 */
export type AskedVault = string;

export type CommitGap = "no-repository" | "no-person" | "history-cut" | "code-unreached" | "too-slow" | "unreadable";

/**
 * The person's own commits that name an agent, as `WorkDay` counts them.
 */
export type CommitWeek = { commits: Count,
/**
 * Days with such a commit.
 */
days: Count,
/**
 * Parts of the code they touched: three folders below `src` and `src-tauri`, else two.
 */
parts: Count, };

/**
 * How many.
 */
export type Count = number;

export type DayAgent = { agent: NamedAgent,
/**
 * Never zero.
 */
commits: Count, };

export type DaysSoFar = {
/**
 * Today when the read began, and the last of the days looked at.
 */
lastDate: string,
/**
 * The days known to have a commit or a session, oldest first. A day only gains by what is
 * still read.
 */
days: Array<WorkDay>,
/**
 * Every day is known; what the commits changed is still read.
 */
areAllKnown: boolean, };

/**
 * A duration or an age in milliseconds; its field ends in `Ms`.
 */
export type Millis = number;

/**
 * A moment, told as RFC 3339 in UTC to the millisecond, `2026-12-24T07:13:54.567Z`; its field ends
 * in `At`.
 */
export type Moment = string;

/**
 * An agent program by its product, never a version of its model.
 */
export type NamedAgent = "claude" | "codex" | "cursor" | "copilot" | "gemini";

/**
 * What the main branch held at the end of the week, whoever wrote it: the project's counts, and not
 * one person's. Where there is no main branch it is the checked-out one.
 */
export type ProjectWeek = {
/**
 * Documents in the open map's folders of concepts; `null` where the map lies outside the
 * repository of its code.
 */
conceptDocuments: Count | null,
/**
 * Skills, agent files and rules in `.claude/` and `.agents/`, one in both counted once.
 */
agentGuides: Count, };

export type SessionGap = "unsupported" | "checks-off" | "never-checked" | "newer-atlas" | "code-unreached" | "unreadable";

/**
 * The person's sessions. Each stands, with all it did and the runs it started, in the week it
 * began.
 */
export type SessionWeek = {
/**
 * Main sessions.
 */
sessions: Count,
/**
 * Days on which a main session began.
 */
days: Count,
/**
 * Typed in main sessions; what a run was given, an agent wrote.
 */
typedMessages: Count, mainToolCalls: Count,
/**
 * Of subagents and teammates.
 */
runToolCalls: Count,
/**
 * Without the teammates, as Improve counts them.
 */
subagentRuns: Count, teammateRuns: Count,
/**
 * The turns of main sessions added up: sessions side by side make more of it than the clock
 * shows.
 */
turnMs: Millis,
/**
 * The most that the turns of one main session add up to.
 */
longestSessionTurnMs: Millis,
/**
 * Main sessions whose turns say how long they took: older agent programs wrote no time, and
 * such a session adds nothing to the two figures above.
 */
timedSessions: Count,
/**
 * Main sessions that can be judged for Improve's costly habits: one shows, or every figure is
 * known.
 */
sessionsJudged: Count,
/**
 * Those of them in which no costly habit shows.
 */
sessionsWithoutHabit: Count, };

export type WorkDay = { date: string,
/**
 * Commits, merges aside, that name an agent as co-author and whose author, read through the
 * repository's mailmap, has the address or the name this repository's Git is set to; by the
 * author's time. A namesake in the same project is counted too.
 */
commits: Count,
/**
 * Whose names those commits carry, in the order of `NamedAgent`. One that names two agents
 * counts for each, so these may add up to more than `commits`.
 */
agents: Array<DayAgent>,
/**
 * Main sessions that began on it.
 */
sessions: Count, };

/**
 * A part is `null` where its source does not reach back to the week or cannot be read; a week of
 * zeros was quiet.
 */
export type WorkWeek = { firstDate: string, lastDate: string, commits: CommitWeek | null, sessions: SessionWeek | null, project: ProjectWeek | null, };

/**
 * Every date is `YYYY-MM-DD` on this computer's clock.
 */
export type WorkYear = {
/**
 * The first of the days looked at, a Monday.
 */
firstDate: string,
/**
 * Today when it was read, and the last of those days.
 */
lastDate: string,
/**
 * The days with a commit or a session, oldest first.
 */
days: Array<WorkDay>,
/**
 * All 53, oldest first, each from Monday to Sunday; the last holds today.
 */
weeks: Array<WorkWeek>,
/**
 * The day the oldest session in Improve's ledger began. Nothing is known of sessions before it:
 * the ledger forgets after the time chosen in Settings.
 */
sessionsFromDate: string | null,
/**
 * The end of Improve's last check; a later session is not counted yet.
 */
sessionsCheckedAt: Moment | null,
/**
 * Why the commits and the project's counts tell less than all; empty when nothing is missing.
 */
commitGaps: Array<CommitGap>,
/**
 * Why the sessions tell less than all.
 */
sessionGaps: Array<SessionGap>, };

export type ZoneOffset = {
/**
 * Minutes from 1970 to the first at which it holds.
 */
fromMinute: number,
/**
 * From UTC.
 */
minutesEast: number, };
