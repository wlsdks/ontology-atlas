import type { Page } from "@playwright/test";

import type {
  BranchChecks, CheckJob, CheckRun, CheckState, DeployedEnvironment, DeploymentArrival, GitGithubFollowRead, GithubDeployments, GithubFailure, GithubLine, GithubOrigin, GithubPlace, GithubRunJobs, GithubRuns,
} from "@/shared/contract/git-history";
import type { GitPastCommit } from "@/shared/lib/git/repository/history";

import { fakeOperations } from "../fake-operations";

/** When GitHub was asked in these specs, in the zone of `ZONE`. */
export const NOW = "2026-12-30T01:31:00+09:00";
export const ZONE = "Asia/Seoul";
export const REPOSITORY = "someone/orders";

export const hashOf = (letter: string, index = 0) => (letter + index.toString(16).padStart(3, "0")).repeat(10);

export const lineOf = (commits: readonly GitPastCommit[], branch = "main"): GithubLine => ({
  branch,
  commits: commits.slice(0, 36).map(({ hash, shortHash, subject, isoTime }) => ({ hash, shortHash, title: subject.replace(/^\w+(\([^)]*\))?: /, "").replace(/ \(#\d+\)$/, ""), at: isoTime })),
});

let runs = 0;
export const runOf = (workflow: string, state: CheckState, startedAt: string, endedAt: string | null = null, more: Partial<CheckRun> = {}): CheckRun => {
  runs += 1;
  return { id: String(9000 + runs), workflow, state, githubWord: null, startedAt, endedAt, url: `https://github.com/${REPOSITORY}/actions/runs/${9000 + runs}`, ...more };
};
export const jobOf = (name: string, state: CheckJob["state"], [queuedAt, startedAt, endedAt]: (string | null)[], more: Partial<CheckJob> = {}): CheckJob => ({
  name, state, githubWord: null, queuedAt: queuedAt ?? null, startedAt: startedAt ?? null, endedAt: endedAt ?? null, url: `https://github.com/${REPOSITORY}/actions/runs/1/job/1`, steps: 12, step: null, ...more,
});
export const branchOf = (name: string, state: CheckState, hash: string, startedAt: string, more: Partial<BranchChecks> = {}): BranchChecks => ({
  name, owner: null, state, githubWord: null, hash, shortHash: hash.slice(0, 10), title: `work on ${name}`, onThisComputer: true, newerHere: null, workflows: ["Checks"], otherPassed: 0, passed: state === "passed" ? 1 : 0, startedAt, ...more,
});
export const environmentOf = (name: string, hash: string, behind: number | null, more: Partial<DeployedEnvironment> = {}): DeployedEnvironment => ({
  id: `deployment of ${name}`, name, hash, sentAt: "2026-12-30T00:22:00+09:00", behind, onBranch: behind !== null, onThisComputer: true, arrival: null, ...more,
});
export const runsOf = (commits: Record<string, CheckRun[]>, branches: BranchChecks[], more: Partial<GithubRuns> = {}): GithubRuns => {
  const count = (state: CheckState) => branches.filter((branch) => branch.state === state).length;
  return {
    askedAt: NOW,
    oldestRunAt: null,
    commits: Object.fromEntries(Object.entries(commits).map(([hash, own]) => [hash, { state: own[0]!.state, githubWord: own[0]!.githubWord, runs: own }])),
    withoutRun: [],
    partlySeen: [],
    branches,
    counts: { waiting: count("waiting"), failed: count("failed"), running: count("running") },
    limit: { left: 57, resetsAt: "2026-12-30T02:20:00+09:00" },
    ...more,
  };
};

export interface GithubWorld {
  origin?: GithubOrigin;
  line: GithubLine | null;
  /** What each question is answered; a failure or its kind alone where GitHub gives none. */
  runs: GithubRuns | GithubFailure;
  jobs?: Record<string, GithubRunJobs | GithubFailure>;
  deployments?: GithubDeployments | GithubFailure;
  arrivals?: Record<string, DeploymentArrival>;
  /** The person had switched on that Atlas keeps this repository up to date. */
  isFollowed?: boolean;
  /** `false` where the switch cannot be written down. */
  keepsSwitch?: boolean;
  /** Another repository was asked about a moment ago, so nothing is due yet. */
  isHeldUp?: boolean;
  /** How long an answer takes. */
  ms?: number;
}

const isFailure = <Answer extends object>(answer: Answer | GithubFailure): answer is GithubFailure => "kind" in answer;

/** Stands in for Rust with GitHub behind it. It keeps answers as Rust does and writes down each request that would leave this computer. */
export async function fakeGithub(page: Page, world: GithubWorld): Promise<{ requests: string[]; world: GithubWorld }> {
  const requests: string[] = [];
  const place: GithubPlace = { origin: world.origin ?? { kind: "github", repository: REPOSITORY }, line: world.line, answer: null, deployments: null, limit: null, isFollowed: world.isFollowed ?? false };
  const known = new Set<string>();
  let wanted = false;
  const answer = async <Answer extends object>(request: string, given: Answer | GithubFailure | undefined, keep: (ok: Answer) => void = () => {}) => {
    requests.push(request);
    if (world.ms) await new Promise((resolve) => setTimeout(resolve, world.ms));
    if (given === undefined) return { kind: "failed" as const, why: { kind: "unreachable" as const } };
    if (isFailure(given)) return { kind: "failed" as const, why: given };
    keep(given);
    return { kind: "answered" as const, ok: given };
  };
  /** As Rust: one request that is due a call, and the next one is a long time off. */
  const follow = async (openRuns: readonly string[]): Promise<GitGithubFollowRead> => {
    if (!place.isFollowed) return { kind: "off" };
    if (world.isHeldUp) return { kind: "waits", nextAt: new Date(Date.parse(NOW) + 75_000).toISOString() };
    const nextAt = new Date(Date.parse(NOW) + 600_000).toISOString();
    const said = async (given: Promise<{ kind: "answered" } | { kind: "failed"; why: GithubFailure }>, about: Extract<GitGithubFollowRead, { kind: "asked" }>["about"]): Promise<GitGithubFollowRead> => {
      const said = await given;
      const why = said.kind === "failed" ? said.why : undefined;
      return { kind: "asked", about, failure: why ?? null, nextAt: why === undefined ? NOW : nextAt };
    };
    if (place.answer === null) return said(answer("runs", world.runs, (ok) => Object.assign(place, { answer: ok, limit: ok.limit })), { kind: "runs" });
    const unread = openRuns.find((id) => !known.has(id));
    if (unread !== undefined) return said(answer(`run ${unread}`, world.jobs?.[unread], () => known.add(unread)), { kind: "jobs", runId: unread });
    if (place.deployments === null && world.deployments !== undefined) return said(answer("deployments", world.deployments, (ok) => Object.assign(place, { deployments: ok })), { kind: "deployments" });
    return { kind: "waits", nextAt };
  };
  await fakeOperations(page, {
    git_github_follow: ({ openRuns }) => follow(openRuns),
    git_github_follow_set: {
      offer: ({ isOn }) => {
        wanted = isOn;
        return { shown: null };
      },
      press: () => {
        if (world.keepsSwitch === false) return [{ kind: "not-done", failure: { code: "github-follow-not-kept", class: "outside", retry: { kind: "ask" } } }];
        place.isFollowed = wanted;
        return [{ kind: "done", did: null }];
      },
    },
    git_github_place: () => ({ kind: "read", place: structuredClone(place) }),
    git_github_runs: () => answer("runs", world.runs, (ok) => Object.assign(place, { answer: ok, limit: ok.limit })),
    git_github_run: ({ runId, again }) => {
      const given = world.jobs?.[runId];
      if (known.has(runId) && !again && given !== undefined && !isFailure(given)) return { kind: "answered", ok: given };
      return answer(`run ${runId}`, given, () => known.add(runId));
    },
    git_github_deployments: () => answer("deployments", world.deployments, (ok) => Object.assign(place, { deployments: ok })),
    git_github_deployment: ({ deploymentId }) =>
      answer(deploymentId, world.arrivals?.[deploymentId], (arrival) => {
        if (place.deployments) place.deployments = { ...place.deployments, environments: place.deployments.environments.map((each) => (each.id === deploymentId ? { ...each, arrival } : each)) };
      }),
  });
  return { requests, world };
}
