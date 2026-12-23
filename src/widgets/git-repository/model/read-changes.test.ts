import { describe, expect, it } from "vitest";

import recorded from "../../../../tests/fixtures/git-screen/git_repository_changes.json";
import { landFailure, landRead, layOver, movesRows, NOTHING_READ, type RepositoryRead } from "./read-changes";

const answer = (state: string) =>
  ({ ...recorded.find((each) => each.state === state)!.answer, stopped: null }) as unknown as RepositoryRead;
const quiet = answer("every kind");
const locked = (forSeconds: number, tookMs = 80): RepositoryRead => ({
  ...answer("another Git holds the lock"),
  lock: { file: "/work/shop/.git/index.lock", forSeconds },
  tookMs,
});
const NOW = 1_000_000;

describe("landRead", () => {
  it("shows a quiet answer and asks again in ten seconds", () => {
    expect(landRead(NOTHING_READ, quiet, NOW)).toEqual({ shown: quiet, shownAtMs: NOW, notice: null, isSlow: false, nextInMs: 10_000 });
  });

  it("waits ten times a slow read, and ten seconds again after a quick one", () => {
    const slow = landRead(NOTHING_READ, { ...quiet, tookMs: 1_500 }, NOW);
    expect(slow).toMatchObject({ isSlow: true, nextInMs: 15_000 });
    expect(landRead(slow, quiet, NOW).nextInMs).toBe(10_000);
  });

  it("keeps the rows that stand while another Git writes, and asks again after a second", () => {
    const stood = landRead(NOTHING_READ, quiet, NOW);
    expect(landRead(stood, locked(3), NOW + 1)).toEqual({ ...stood, nextInMs: 1_000 });
  });

  it("shows what a press of the person's own came to, whoever writes by then", () => {
    const stood = landRead(NOTHING_READ, quiet, NOW);
    const after = locked(0);
    expect(landRead(stood, after, NOW + 1, { isOwnLock: true, hasActed: true })).toMatchObject({ shown: after, notice: null, nextInMs: 1_000 });
  });

  it("shows the rows with a line on arrival, and once the lock is ten seconds old", () => {
    const onArrival = landRead(NOTHING_READ, locked(0), NOW);
    expect(onArrival.shown?.rows).toHaveLength(1);
    expect(onArrival.notice).toEqual({ kind: "gitBusy" });
    expect(landRead(onArrival, locked(1), NOW).notice).toEqual({ kind: "gitBusy" });
    const stood = landRead(NOTHING_READ, quiet, NOW);
    expect(landRead(stood, locked(9), NOW).shown).toBe(quiet);
    expect(landRead(stood, locked(10), NOW).notice).toEqual({ kind: "gitBusy" });
  });

  it("names the lock's file and the time it dates from after ten minutes, and stops hurrying", () => {
    const left = landRead(NOTHING_READ, locked(600), NOW);
    expect(left.notice).toEqual({ kind: "lockLeft", sinceMs: NOW - 600_000, file: "/work/shop/.git/index.lock" });
    expect(left.nextInMs).toBe(10_000);
  });

  it("keeps the same rows and says nothing while Atlas itself holds the lock, however long", () => {
    const stood = landRead(NOTHING_READ, quiet, NOW);
    expect(landRead(stood, locked(3), NOW + 1, { isOwnLock: true })).toEqual({ ...stood, nextInMs: 1_000 });
    for (const forSeconds of [0, 12, 700]) {
      expect(landRead(NOTHING_READ, locked(forSeconds), NOW, { isOwnLock: true })).toMatchObject({ notice: null, shown: { rows: [{}] } });
    }
  });

  it("does not ask every second for a read that takes longer than that", () => {
    expect(landRead(NOTHING_READ, locked(0, 2_000), NOW).nextInMs).toBe(20_000);
  });

  it("drops the line with the first quiet answer", () => {
    expect(landRead(landRead(NOTHING_READ, locked(60), NOW), quiet, NOW).notice).toBeNull();
    expect(landRead(landFailure(NOTHING_READ), quiet, NOW).notice).toBeNull();
  });
});

describe("layOver", () => {
  const stood = landRead(NOTHING_READ, quiet, NOW);
  const moved = { ...quiet, rows: quiet.rows.slice(1) };
  const renewed = { ...quiet, rows: quiet.rows.map((row) => ({ ...row, stamp: "other" })) };
  it.each([
    ["other rows", moved, {}, "shown"],
    ["other rows under the pointer", moved, { isOver: true }, "held"],
    ["the same rows with other text under the pointer", renewed, { isOver: true }, "shown"],
    ["other rows under the pointer after a press", moved, { isOver: true, hasActed: true }, "shown"],
    ["rows under a short lock", locked(3), {}, "kept"],
    ["rows under a short lock and the pointer", locked(3), { isOver: true }, "kept"],
    ["rows under a short lock after a press", locked(3), { hasActed: true }, "shown"],
    ["rows under a long lock", locked(12), {}, "shown"],
    ["rows under a long lock and the pointer", locked(12), { isOver: true }, "held"],
    ["rows under a long lock after a press", locked(12), { hasActed: true }, "shown"],
    ["rows under a long lock and the pointer after a press", locked(12), { isOver: true, hasActed: true }, "shown"],
    ["rows under the short lock of Atlas itself", locked(3), { isOwnLock: true }, "kept"],
    ["rows under the long lock of Atlas itself", locked(12), { isOwnLock: true }, "shown"],
    ["rows under the long lock of Atlas itself and the pointer", locked(12), { isOwnLock: true, isOver: true }, "held"],
    ["rows under the lock of Atlas itself after the press", locked(0), { isOwnLock: true, hasActed: true }, "shown"],
  ] as const)("%s", (_, answer, at, stands) => {
    const { next, stands: came } = layOver(stood, answer, NOW + 1, { isOver: false, hasActed: false, isOwnLock: false, ...at });
    expect(came).toBe(stands);
    expect(next.shown).toBe(stands === "shown" ? answer : quiet);
  });

  it.each([
    ["no lock", moved, false, null],
    ["a short lock", locked(0), false, "gitBusy"],
    ["a long lock", locked(12), false, "gitBusy"],
    ["the lock of Atlas itself", locked(0), true, null],
  ] as const)("holds nothing back on arrival under %s", (_, answer, isOwnLock, notice) => {
    const { next, stands } = layOver(NOTHING_READ, answer, NOW, { isOver: true, hasActed: false, isOwnLock });
    expect([stands, next.shown, next.notice?.kind ?? null]).toEqual(["shown", answer, notice]);
  });
});

describe("landFailure", () => {
  it("keeps the last rows and their time, or has none", () => {
    const stood = landRead(NOTHING_READ, quiet, NOW);
    expect(landFailure(stood)).toMatchObject({ shown: quiet, shownAtMs: NOW, notice: { kind: "readFailed" } });
    expect(landFailure(NOTHING_READ)).toMatchObject({ shown: null, notice: { kind: "readFailed" } });
  });
});

describe("movesRows", () => {
  it("is true for another file, and not for another content of the same files", () => {
    const renewed = { ...quiet, rows: quiet.rows.map((row) => ({ ...row, stamp: "other" })) };
    expect(movesRows(quiet, renewed)).toBe(false);
    expect(movesRows(quiet, { ...quiet, rows: quiet.rows.slice(1) })).toBe(true);
    expect(movesRows(null, quiet)).toBe(false);
  });
});
