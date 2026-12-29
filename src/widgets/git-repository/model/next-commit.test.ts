import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { GitCommitAnswer } from "@/shared/lib/git/repository/commit";
import { holdsKeptWords } from "@/shared/lib/navigation/kept-words";
import { clearArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory-store";

import { commit, finishMerge, pushCommitted, wordsHaveStood, type PushWay } from "./commit-press";
import { changeNextCommit, landRun, nextCommitOf, pushHeldBy, saidAfterAnEdit, type CommitSaid } from "./next-commit";
import { readFiles, settleReadings } from "./read-files";
import { isTicked, keepListed, leftOutOf, NO_TICKS, setTick } from "./ticks";

const git = vi.hoisted(() => ({
  commit: vi.fn<(...asked: unknown[]) => Promise<unknown>>(),
  push: vi.fn<(...asked: unknown[]) => Promise<unknown>>(),
  finish: vi.fn<(...asked: unknown[]) => Promise<unknown>>(),
}));
vi.mock("@/shared/lib/git/repository/commit", () => ({ gitCommitChosen: git.commit, gitCommitStop: vi.fn() }));
vi.mock("@/shared/lib/git/repository/merge", () => ({ gitMergeFinish: git.finish }));
vi.mock("@/shared/lib/git/tauri-git", () => ({ gitPushOnly: git.push }));

const REPO = "/repo";
const upstream = { upstream: "origin/main", isFirst: false };
const way: PushWay = { branch: "main", ...upstream };
const made = (more: Partial<Extract<GitCommitAnswer, { state: "committed" }>> = {}): GitCommitAnswer => ({
  state: "committed", hash: "abc", files: 1, alsoHeld: [], stopped: false, stillStaged: [], ...more,
});
const row = (path: string, startsTicked = true) => ({ path, startsTicked, leftOut: null, noTick: null });
const rows = [row("a.ts"), row("b.ts"), row("c.ts")];

const press = (pushesToo = false) =>
  commit(REPO, { subject: "Say what changed", description: null, files: [{ path: "a.ts", oldPath: null, stamp: "1" }], leftOut: leftOutOf(nextCommitOf(REPO).ticks, rows), runsHooks: true, pushesToo, way });
/** What the screen does once the files are read again. */
const read = () => changeNextCommit(REPO, landRun(nextCommitOf(REPO)));

beforeEach(() => {
  vi.useFakeTimers();
  changeNextCommit(REPO, { title: "Say what changed", description: "Why", ticks: setTick(NO_TICKS, rows, "b.ts", false) });
});
afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
  clearArrivalMemory();
});

it("keeps message and ticks through every answer that made no commit", async () => {
  const before = nextCommitOf(REPO);
  const refusals: GitCommitAnswer[] = [
    { state: "refused", by: "hook", output: ["no"], stillStaged: [] },
    { state: "stopped", stillStaged: [] },
    { state: "changed", paths: ["a.ts"] },
    { state: "branchMoved" },
    { state: "locked", file: ".git/index.lock", stillStaged: [] },
    { state: "noIdentity" },
  ];
  for (const answer of refusals) {
    git.commit.mockResolvedValueOnce(answer);
    await press();
    read();
    const { title, description, ticks, run, said } = nextCommitOf(REPO);
    expect({ title, description, ticks, run }).toEqual({ title: before.title, description: before.description, ticks: before.ticks, run: null });
    expect(said).toMatchObject({ kind: "answered", answer });
  }
  // The second is a wait for another change of the repository that lasted too long.
  for (const error of ["git-timeout", "act-busy"]) {
    git.commit.mockRejectedValueOnce(error);
    await press();
    read();
    const { title, description, ticks, run } = nextCommitOf(REPO);
    expect({ title, description, ticks, run }).toEqual({ title: before.title, description: before.description, ticks: before.ticks, run: null });
    expect(nextCommitOf(REPO).said).toEqual({ kind: "failed", error });
  }
  expect(holdsKeptWords()).toBe(true);
});

it("keeps each folder's words apart, and says they are typed until they are gone", () => {
  expect(nextCommitOf("/other").title).toBe("");
  changeNextCommit("/other", { title: "Another folder's" });
  expect(nextCommitOf(REPO).title).toBe("Say what changed");
  changeNextCommit(REPO, { title: " ", description: "" });
  expect(holdsKeptWords()).toBe(true);
  changeNextCommit("/other", { title: "" });
  expect(holdsKeptWords()).toBe(false);
});

it("uses the words up with a commit, and leaves out by hand what was left out", async () => {
  git.commit.mockResolvedValueOnce(made());
  await press();
  // Still what was typed: the files on the screen are the old ones until they are read again.
  expect(nextCommitOf(REPO).title).toBe("Say what changed");
  // The read that follows a commit lists the committed files no more, and drops what was said of them.
  changeNextCommit(REPO, { ticks: keepListed(nextCommitOf(REPO).ticks, [row("b.ts")]) });
  read();
  const { title, description, ticks } = nextCommitOf(REPO);
  expect({ title, description }).toEqual({ title: "", description: null });
  expect(holdsKeptWords()).toBe(false);
  expect(rows.map((each) => isTicked(ticks, each))).toEqual([true, false, true]);
  expect(isTicked(ticks, row("d.ts"))).toBe(true);
});

it("ends what was read of the committed files alone, once a list is without them", async () => {
  const read = { stamp: "1", landedAtMs: 0 };
  readFiles.change(REPO, { files: new Map([["a.ts", read], ["b.ts", read]]) });
  git.commit.mockResolvedValueOnce({ state: "stopped", stillStaged: [] });
  await press();
  expect([...readFiles.of(REPO).files.keys()]).toEqual(["a.ts", "b.ts"]);
  changeNextCommit(REPO, landRun(nextCommitOf(REPO)));
  git.commit.mockResolvedValueOnce(made());
  await press();
  const readOnes = () => [...readFiles.of(REPO).files.keys()];
  settleReadings(REPO, new Map([["a.ts", "saved while the hook ran"], ["b.ts", "1"]]));
  expect(readOnes(), "nobody was shown what it holds now").toEqual(["a.ts", "b.ts"]);
  settleReadings(REPO, new Map([["b.ts", "1"]]));
  expect(readOnes()).toEqual(["b.ts"]);
});

it("ends what was read of the files a finished merge took in", async () => {
  const read = { stamp: "1", landedAtMs: 0 };
  readFiles.change(REPO, { files: new Map(["settled.ts", "other.ts"].map((path) => [path, read])) });
  const settled = { path: "settled.ts", stamp: "1", places: 0, shape: "marks", settled: "edited", sides: { ours: 1, theirs: 1 }, image: false } as const;
  const finish = () => finishMerge(REPO, { files: [settled], named: null, runsHooks: true, branch: "main", showAgain: async () => undefined });
  git.finish.mockResolvedValueOnce({ state: "stopped", stillStaged: [] });
  await finish();
  changeNextCommit(REPO, landRun(nextCommitOf(REPO)));
  expect(readFiles.of(REPO).files.size).toBe(2);
  git.finish.mockResolvedValueOnce(made());
  await finish();
  settleReadings(REPO, new Map([["other.ts", "1"]]));
  expect([...readFiles.of(REPO).files.keys()]).toEqual(["other.ts"]);
});

it("holds a push back while hooks run, and until a commit that holds more has said so", async () => {
  const held = () => pushHeldBy(nextCommitOf(REPO));
  expect(held()).toBeNull();
  let answer = (_: unknown) => {};
  git.commit.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  const pressed = press();
  expect(held()).toBeNull();
  await vi.advanceTimersByTimeAsync(300);
  expect(held()).toBe("running");
  answer(made({ alsoHeld: [{ path: "hook.ts", oldPath: null }] }));
  await vi.advanceTimersByTimeAsync(400);
  await pressed;
  expect(held()).toBe("unnamed");
  read();
  expect(held()).toBeNull();
  for (const [answered, by] of [[made(), null], [{ state: "changed", paths: ["a.ts"] }, null]] as const) {
    git.commit.mockResolvedValueOnce(answered);
    await press();
    expect(held()).toBe(by);
    read();
  }
  git.commit.mockRejectedValueOnce("commit-made-not-compared: HEAD");
  await press();
  expect(held()).toBe("unnamed");
});

it("takes the words of a commit that was made but could not be compared", async () => {
  git.commit.mockRejectedValueOnce("commit-made-not-compared: HEAD");
  await press();
  read();
  expect(nextCommitOf(REPO)).toMatchObject({ title: "", said: { kind: "failed" } });
});

it("pushes only a commit that holds what was shown and was not stopped", async () => {
  for (const answer of [made({ alsoHeld: [{ path: "a.ts", oldPath: null }] }), made({ stopped: true })]) {
    git.commit.mockResolvedValueOnce(answer);
    await press(true);
    read();
    expect(nextCommitOf(REPO).said).toMatchObject({ push: { state: "held" } });
  }
  expect(git.push).not.toHaveBeenCalled();

  git.push.mockResolvedValue({ pushed: true, upstreamSet: true, message: null, guidance: null });
  await pushCommitted(REPO, "after a pull", upstream);
  read();
  expect(git.push).toHaveBeenCalledExactlyOnceWith(REPO, "main", "after a pull", "origin/main", false);
  expect(nextCommitOf(REPO).said).toMatchObject({ answer: { state: "committed" }, push: { state: "done" } });

  git.commit.mockResolvedValueOnce(made());
  await press(true);
  expect(git.push).toHaveBeenCalledTimes(2);
});

it("keeps what was typed since when only the push runs", async () => {
  git.commit.mockResolvedValueOnce(made({ stopped: true }));
  await press(true);
  read();
  changeNextCommit(REPO, { title: "The next one" });
  git.push.mockRejectedValueOnce("push-state-changed");
  await pushCommitted(REPO, "after a pull", upstream);
  read();
  expect(nextCommitOf(REPO)).toMatchObject({ title: "The next one", said: { push: { state: "failed", why: "push-state-changed" } } });
});

it("runs one press at a time, and says so only once it takes a while", async () => {
  let answer: (value: unknown) => void = () => {};
  git.commit.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  const running = press();
  await press();
  expect(git.commit).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(299);
  expect(nextCommitOf(REPO).run?.shownSinceMs).toBeNull();
  await vi.advanceTimersByTimeAsync(1);
  expect(nextCommitOf(REPO).run?.shownSinceMs).not.toBeNull();
  answer(made());
  await running;
  // The files can be read from here on, though the words are to stand a while.
  expect(nextCommitOf(REPO).run?.outcome).not.toBeNull();
  const stood = vi.fn();
  void wordsHaveStood(nextCommitOf(REPO).run).then(stood);
  await vi.advanceTimersByTimeAsync(399);
  expect(stood).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(stood).toHaveBeenCalled();
});

it("drops a plain result at the next edit, and keeps one the person still has to act on", () => {
  const said = (answer: GitCommitAnswer, state: "unasked" | "held" = "unasked"): CommitSaid => ({ kind: "answered", answer, branch: "main", push: { state } });
  expect(saidAfterAnEdit(said(made()))).toBeNull();
  expect(saidAfterAnEdit(said({ state: "changed", paths: ["a.ts"] }))).toBeNull();
  for (const kept of [said(made(), "held"), said(made({ alsoHeld: [{ path: "a.ts", oldPath: null }] })), said(made({ stillStaged: ["a.ts"] })), said({ state: "stopped", stillStaged: [] })]) {
    expect(saidAfterAnEdit(kept)).toBe(kept);
  }
});

it("finishes a merge with Git's own words, and leaves those of the next commit as they are", async () => {
  const before = nextCommitOf(REPO);
  const finish = () => finishMerge(REPO, { files: [{ path: "a.ts", stamp: "1", places: 0, shape: "marks", settled: "edited", sides: { ours: 1, theirs: 1 }, image: false }], named: null, runsHooks: true, branch: "main", showAgain: async () => undefined });
  const notReady = { state: "notReady", paths: ["a.ts"] };
  git.finish.mockResolvedValueOnce(notReady);
  await finish();
  read();
  expect(git.finish).toHaveBeenCalledWith(REPO, [{ path: "a.ts", stamp: "1" }]);
  // A refusal of the merge is never one of the form's.
  expect(nextCommitOf(REPO)).toMatchObject({ run: null, said: before.said, notFinished: { kind: "answered", answer: notReady } });

  git.finish.mockResolvedValueOnce(made());
  await finish();
  read();
  const { title, description, ticks, said, notFinished } = nextCommitOf(REPO);
  expect({ title, description, ticks }).toEqual({ title: before.title, description: before.description, ticks: before.ticks });
  expect([said, notFinished]).toMatchObject([{ kind: "answered", answer: { state: "committed" } }, null]);
});
