import type { ArrivalState, CheckJob, CheckState, CommitChecks, DeployedEnvironment, GithubRuns } from "@/shared/contract/git-history";

/** What Atlas shows of a commit: a state GitHub answered, that it ran nothing, or that it is not known. */
export type MarkState = Exclude<CheckState, "unrecognized"> | "none";

export const markOf = (state: CheckState): MarkState => (state === "unrecognized" ? "none" : state);

/** What the answer says nothing of is unknown: neither passed nor without a run. */
export function markOfCommit(answer: GithubRuns | null, hash: string): { state: MarkState; checks: CommitChecks | null } {
  const checks = answer?.commits[hash] ?? null;
  if (checks) return { state: markOf(checks.state), checks };
  return { state: answer?.withoutRun.includes(hash) ? "none" : "unknown", checks: null };
}

/** Its pressing asks for the jobs, for something in it is not over or went wrong. */
export const asksOnOpen = (state: CheckState): boolean => state === "failed" || state === "waiting" || state === "running";

/** More jobs than this fold those that passed. */
const JOBS_AT_A_LOOK = 8;

export interface FoldedJobs {
  shown: CheckJob[];
  /** Folded into one line between those before and after them; empty where all are shown. */
  folded: CheckJob[];
}

/** Of jobs in the order Rust gives them, the gravest first. */
export function foldPassed(jobs: readonly CheckJob[], isUnfolded: boolean): FoldedJobs {
  if (isUnfolded || jobs.length <= JOBS_AT_A_LOOK) return { shown: [...jobs], folded: [] };
  return { shown: jobs.filter(({ state }) => state !== "passed"), folded: jobs.filter(({ state }) => state === "passed") };
}

export const ARRIVAL_MARK: Readonly<Record<ArrivalState, MarkState>> = { success: "passed", failure: "failed", pending: "running", inactive: "cancelled", unrecognized: "none" };

/** The oldest first, as the line goes; one off the line leads. */
export const byPlaceOnLine = (environments: readonly DeployedEnvironment[]): DeployedEnvironment[] => [...environments].sort((a, b) => (b.behind ?? Infinity) - (a.behind ?? Infinity) || 0);
