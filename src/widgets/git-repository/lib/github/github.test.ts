import { describe, expect, it } from "vitest";

import type { ArrivalState, CheckJob, DeployedEnvironment, GithubRuns } from "@/shared/contract/git-history";

import { countsOfStates, markOf, markOfCommit } from "./check-states";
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

it("counts the jobs of each state, those that passed first", () => {
  expect(countsOfStates([job("a", "cancelled"), job("b", "passed"), job("c", "skipped"), job("d", "passed")])).toEqual([["passed", 2], ["cancelled", 1], ["skipped", 1]]);
});
