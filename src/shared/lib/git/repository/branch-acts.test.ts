import { afterEach, describe, expect, it, vi } from "vitest";

import type { BranchActOffer, BranchSwitched } from "@/shared/contract/branch-acts";
import { wroteInApp } from "@/shared/lib/edit-provenance/app-write-windows";
import { invokeOf, type ActFake } from "@/tests/helpers/fake-operations";
import { countForMerge, createBranch, dropStash, findSetAside, lastMerge, lookAtMerge, makeStash, mergeBranch, prepareSwitch, restoreStash, returnStash, switchBranch, undoMerge } from "./branch-acts";

const rust = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  invoke: rust.invoke,
  Channel: class {},
}));

const seen = { branch: "main", head: "a".repeat(40) };
const stash = "b".repeat(40);
const from = { kind: "local", branch: "기능/결제" } as const;
const merged = { branch: "main", before: "a".repeat(40), commit: stash };
const READY: BranchActOffer = { kind: "ready" };
const MOVED: BranchActOffer = { kind: "refused", why: { kind: "moved", now: { branch: "기능/결제", head: null } } };
const WENT: BranchSwitched = { kind: "switched", branch: "기능/결제", stash: null, isHookLeftOut: false, leftCommit: null, notWritten: [] };
const refusedWith = <Code extends string>(code: Code) => ({ code, class: "changed", retry: { kind: "never" } }) as const;

/** Rust offers each of `shown` in turn, the last one again and again. */
function rustOffers(shown: BranchActOffer[], press: ActFake<"branch_switch">["press"]) {
  const pressed = vi.fn(press);
  const offered = vi.fn(() => ({ shown: shown.length > 1 ? shown.shift()! : shown[0]! }));
  rust.invoke.mockImplementation(invokeOf({ branch_switch: { offer: offered, press: pressed } }));
  return { offered, pressed };
}
const go = () => switchBranch("/repo", { to: { kind: "local", branch: "기능/결제" }, changes: "bring", seen });

afterEach(() => vi.clearAllMocks());

describe("one press of an act on branches", () => {
  it("is offered and pressed at once, as a change of this app", async () => {
    const { pressed } = rustOffers([READY], () => {
      expect(wroteInApp("/repo", Date.now())).toBe(true);
      return [{ kind: "done", did: WENT }];
    });
    await expect(go()).resolves.toEqual(WENT);
    expect(pressed).toHaveBeenCalledOnce();
  });

  it("hands a refusal on, and presses nothing", async () => {
    const { pressed } = rustOffers([MOVED], () => []);
    await expect(go()).resolves.toEqual(MOVED);
    expect(pressed).not.toHaveBeenCalled();
  });

  it("looks once more where something moved before the change", async () => {
    const { pressed } = rustOffers([READY, MOVED], () => [{ kind: "not-done", failure: refusedWith("target-changed") }]);
    await expect(go()).resolves.toEqual(MOVED);
    expect(pressed).toHaveBeenCalledOnce();

    const moving = rustOffers([READY], () => [{ kind: "not-done", failure: refusedWith("target-changed") }]);
    await expect(go()).resolves.toEqual({ kind: "failed", code: "target-changed" });
    expect(moving.pressed).toHaveBeenCalledTimes(2);
  });

  it("looks ahead once for a press that may never come, and again only where something moved", async () => {
    const { offered, pressed } = rustOffers([READY], () => [{ kind: "done", did: WENT }]);
    const press = prepareSwitch("/repo", { to: from, changes: "bring", seen });
    expect(offered).toHaveBeenCalledOnce();
    await Promise.resolve();
    expect(pressed).not.toHaveBeenCalled();
    await expect(press()).resolves.toEqual(WENT);
    expect(offered).toHaveBeenCalledOnce();

    const moved = rustOffers([READY, MOVED], () => [{ kind: "not-done", failure: refusedWith("target-changed") }]);
    await expect(prepareSwitch("/repo", { to: from, changes: "bring", seen })()).resolves.toEqual(MOVED);
    expect(moved.offered).toHaveBeenCalledTimes(2);
  });

  it("tells a failure from an ending nobody knows, and tries neither again", async () => {
    const failed = rustOffers([READY], () => [{ kind: "not-done", failure: refusedWith("git-command-failed") }]);
    await expect(go()).resolves.toEqual({ kind: "failed", code: "git-command-failed" });
    expect(failed.pressed).toHaveBeenCalledOnce();

    const unknown = rustOffers([READY], () => [{ kind: "unknown" }]);
    await expect(go()).resolves.toEqual({ kind: "unknown" });
    expect(unknown.pressed).toHaveBeenCalledOnce();
  });
});

it.each([
  ["branch_create", { name: "새것", start: { kind: "here" }, seen }, () => createBranch("/repo", { name: "새것", start: { kind: "here" }, seen })],
  ["branch_merge", { from, commit: stash, atConflict: "refuse", seen }, () => mergeBranch("/repo", { from, commit: stash, atConflict: "refuse", seen })],
  ["merge_undo", merged, () => undoMerge("/repo", merged)],
  ["stash_make", { message: null }, () => makeStash("/repo", null)],
  ["stash_return", { stash }, () => returnStash("/repo", stash)],
  ["stash_drop", { stash }, () => dropStash("/repo", stash)],
  ["stash_restore", { stash }, () => restoreStash("/repo", stash)],
] as const)("%s is asked with what the person chose", async (name, input, ask) => {
  const offered = vi.fn(() => ({ shown: MOVED }));
  rust.invoke.mockImplementation(invokeOf({ [name]: { offer: offered, press: () => [] } }));
  await expect(ask()).resolves.toEqual(MOVED);
  expect(offered).toHaveBeenCalledExactlyOnceWith({ vaultPath: "/repo", ...input });
});

it("tells what a press cut off had set aside", async () => {
  const found = { back: ["새 것.md"], beside: [], kept: [], stashes: [stash] };
  rust.invoke.mockImplementation(invokeOf({ set_aside_found: () => found }));
  await expect(findSetAside("/repo")).resolves.toEqual({ kind: "ok", value: found });
});

it("hands on what a merge would bring", async () => {
  const looked = { here: seen, commit: stash, commits: 2, brings: { kind: "already-in" }, against: null } as const;
  rust.invoke.mockImplementation(invokeOf({ merge_look: () => looked }));
  await expect(lookAtMerge("/repo", from)).resolves.toEqual({ kind: "ok", value: looked });
});

it("counts for a merge before the look, and finds the last one again", async () => {
  const counts = { here: seen, commit: stash, commits: 2, leftFrom: "here", against: null } as const;
  const last = { merge: { ...merged, against: null } };
  rust.invoke.mockImplementation(invokeOf({ merge_count: () => counts, merge_last: () => last }));
  await expect(countForMerge("/repo", from)).resolves.toEqual({ kind: "ok", value: counts });
  await expect(lastMerge("/repo")).resolves.toEqual({ kind: "ok", value: last });
});
