import { describe, expect, it } from "vitest";

import type { ArrivalState, CheckJob, DeployedEnvironment, GithubRuns } from "@/shared/contract/git-history";

import { foldPassed, markOf, markOfCommit } from "./check-states";
import { jobBars, SEEN_UP_TO, workedMs } from "./job-bars";
import { commitsOnLine, gapOnLine } from "./line-layout";
import { reachesOf } from "./reaches";

const job = (name: string, state: CheckJob["state"], more: Partial<CheckJob> = {}): CheckJob => ({ name, state, githubWord: null, queuedAt: null, startedAt: null, endedAt: null, url: null, steps: 0, step: null, ...more });
const at = (minute: number) => new Date(Date.UTC(2026, 11, 30, 1, minute)).toISOString();

describe("what a commit wears", () => {
  const answer: GithubRuns = { askedAt: at(31), oldestRunAt: at(10), commits: { asked: { state: "unrecognized", githubWord: "neutral-ish", runs: [] } }, partlySeen: ["doubtful"], withoutRun: ["idle"], branches: [], counts: { waiting: 0, failed: 0, running: 0 }, limit: null };
  it("never reads a word it does not know as passed", () => expect(markOf("unrecognized")).toBe("none"));
  it("tells a commit without a run from one the answer says nothing of", () => {
    expect(markOfCommit(answer, "idle").state).toBe("none");
    expect(["doubtful", "pushed since"].map((hash) => markOfCommit(answer, hash).state)).toEqual(["unknown", "unknown"]);
    expect(markOfCommit(null, "idle").state).toBe("unknown");
    expect(markOfCommit(answer, "asked").checks?.githubWord).toBe("neutral-ish");
  });
});

it("fits the commits to the line, at least four and at most thirty-six", () => {
  expect([864, 1032, 2000].map((room) => commitsOnLine(room, false, 36))).toEqual([27, 32, 36]);
  expect(commitsOnLine(220, true, 36)).toBe(8);
  expect(commitsOnLine(60, true, 36)).toBe(4);
  expect(commitsOnLine(1052, false, 3)).toBe(3);
});

describe("how far environments are", () => {
  const environment = (name: string, hash: string, behind: number | null, state: ArrivalState | null = null): DeployedEnvironment => ({ id: name, name, hash, sentAt: at(0), behind, onBranch: behind !== null, onThisComputer: true, arrival: state === null ? null : { askedAt: at(1), state, at: null } });
  it("names those on one commit together, the one that lacks most first and one off the line last", () => {
    const reaches = reachesOf([environment("elsewhere", "x", null), environment("pages", "b", 0), environment("release", "a", 19), environment("signing", "a", 19, "success")]);
    expect(reaches.map(({ names, behind }) => [names.join(), behind])).toEqual([["release,signing", 19], ["pages", 0], ["elsewhere", null]]);
  });
  it("keeps apart one whose deployment failed or goes on", () => {
    expect(reachesOf([environment("a", "h", 2, "failure"), environment("b", "h", 2, "success"), environment("c", "h", 2, "pending")]).map(({ arrival }) => arrival)).toEqual(["failure", null, "pending"]);
  });
});

describe("the gap after the commit that was reached", () => {
  it("goes from its tick past the newest commit, with its words where they fit", () => {
    expect(gapOnLine(19, 27, 32, false)).toEqual({ tick: 240, left: 254, width: 606, hasWords: true });
    expect(gapOnLine(2, 27, 32, false)).toMatchObject({ tick: 784, width: 62, hasWords: false });
    expect(gapOnLine(1, 27, 32, false).width).toBe(52);
  });
  it("has no tick where the line does not go back so far", () => expect(gapOnLine(120, 27, 32, false)).toMatchObject({ tick: null, left: 16, hasWords: true }));
});

describe("the bars of a run", () => {
  const run = { askedAt: at(31), startedAt: at(0), endedAt: at(20), jobs: [] };
  it("share one scale from the run's start to its end, and mark the step that failed", () => {
    const failed = job("checks", "failed", { queuedAt: at(5), startedAt: at(10), endedAt: at(20), step: { number: 7, name: "Run it", startedAt: at(15) } });
    expect(jobBars({ ...run, jobs: [failed] })(failed)).toEqual({ wait: { from: 25, to: 50 }, work: { from: 50, to: 100 }, failedFrom: 75 });
  });
  it("end where a running run was seen, and say nothing of the rest", () => {
    const running = job("checks", "running", { startedAt: at(0) });
    expect(jobBars({ ...run, endedAt: null, jobs: [running] })(running).work).toEqual({ from: 0, to: SEEN_UP_TO });
    expect(workedMs(running, at(31))).toBe(31 * 60_000);
  });
  it("draw a job of no time, and nothing for one that has not begun", () => {
    const none = job("quick", "passed", { startedAt: at(20), endedAt: at(20) });
    const { work } = jobBars({ ...run, jobs: [none] })(none);
    expect(work!.to - work!.from).toBeGreaterThan(0);
    expect(work!.to).toBeLessThanOrEqual(100);
    const queued = job("later", "queued", { queuedAt: at(1) });
    expect(jobBars({ ...run, jobs: [queued] })(queued).work).toBeNull();
    expect(workedMs(queued, at(31))).toBeNull();
  });
});

it("folds the jobs that passed only among more than eight", () => {
  const jobs = [job("no", "failed"), job("stopped", "cancelled"), ...Array.from({ length: 6 }, (_, index) => job(`ok ${index}`, "passed"))];
  expect(foldPassed(jobs, false).shown).toHaveLength(8);
  const many = [...jobs, job("later", "queued")];
  expect(foldPassed(many, false).shown.map(({ name }) => name)).toEqual(["no", "stopped", "later"]);
  expect(foldPassed(many, false).folded).toHaveLength(6);
  expect(foldPassed(many, true).folded).toHaveLength(0);
});
