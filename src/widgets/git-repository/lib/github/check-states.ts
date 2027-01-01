import type { ArrivalState, CheckJob, CheckState, CommitChecks, GithubRuns } from "@/shared/contract/git-history";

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

/** How many are in each state, in the order they come first. */
export function countsOfStates(jobs: readonly Pick<CheckJob, "state">[]): [CheckState, number][] {
  const counts = new Map<CheckState, number>();
  for (const { state } of jobs) counts.set(state, (counts.get(state) ?? 0) + 1);
  return [...counts].sort(([a], [b]) => Number(b === "passed") - Number(a === "passed"));
}

export const ARRIVAL_MARK: Readonly<Record<ArrivalState, MarkState>> = { success: "passed", failure: "failed", pending: "running", inactive: "cancelled", unrecognized: "none" };
