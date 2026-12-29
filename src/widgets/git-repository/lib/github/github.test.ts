import { describe, expect, it } from "vitest";

import type { CheckJob, GithubRuns } from "@/shared/contract/git-history";

import { foldPassed, markOf, markOfCommit } from "./check-states";
import { jobBars, SEEN_UP_TO, workedMs } from "./job-bars";
import { commitsOnLine, firstOfDays, seatFlags } from "./line-layout";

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
  expect([1052, 940, 1300, 2000].map((room) => commitsOnLine(room, false, 36))).toEqual([26, 23, 32, 36]);
  expect(commitsOnLine(300, true, 36)).toBe(8);
  expect(commitsOnLine(60, true, 36)).toBe(4);
  expect(commitsOnLine(1052, false, 3)).toBe(3);
});

it("says a day over its first commit, unless the next day comes within three", () => {
  expect(firstOfDays(["a", "a", "a", "b", "b"])).toEqual([0, 3]);
  expect(firstOfDays(["a", "a", "b", "b"])).toEqual([2]);
  expect(firstOfDays([])).toEqual([]);
});

describe("flags under the line", () => {
  it("stand on their commits, share a row where there is room, and turn at the right edge", () => {
    const [first, near, last] = seatFlags([{ x: 100, width: 120 }, { x: 180, width: 100 }, { x: 990, width: 200 }], 1000);
    expect(first).toEqual({ left: 90, width: 120, row: 0, stem: 10, isTurned: false });
    expect(near!.row).toBe(1);
    expect(last).toEqual({ left: 800, width: 200, row: 0, stem: 190, isTurned: true });
  });
  it("never cover one another, whatever their widths and commits", () => {
    for (const total of [300, 700, 1052])
      for (let step = 0; step < total; step += 37) {
        const flags = [{ x: 5, width: 330 }, { x: step, width: 290 }, { x: total - 5, width: 180 }];
        const seats = seatFlags(flags, total);
        for (const [index, a] of seats.entries())
          for (const b of seats.slice(index + 1)) if (a.row === b.row) expect(a.left + a.width + 16 <= b.left || b.left + b.width + 16 <= a.left).toBe(true);
        for (const seat of seats) expect(seat.left).toBeGreaterThanOrEqual(0);
      }
  });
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
