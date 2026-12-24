import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { invokeOf, type AnswerOf } from "@/tests/helpers/fake-operations";

import type { Doing } from "@/shared/contract/git";
import { gitInit, gitInitProject } from "../tauri-git";
import { gitRecheckCommit, gitRecheckUndo } from "../tauri-recheck";
import { startWorkaroundFix } from "@/shared/lib/workarounds/tauri-workarounds";
import { inTurn, useTurnWait } from "./turn-wait";

const app = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: app.invoke, isTauri: () => true }));

const answers = (wait: AnswerOf<"git_wait">) => app.invoke.mockImplementation(invokeOf({ git_wait: () => wait }));
const later = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

it("asks only while a change runs, and tells of its own wait alone", async () => {
  const { result } = renderHook(() => useTurnWait("/repo"));
  let end: () => void = () => {};
  const change = inTurn("/repo", "commit", () => new Promise<void>((resolve) => { end = resolve; }));
  answers({ waiting: [{ doing: "recheck", behind: "commit" }] });
  await later(200);
  expect(app.invoke).toHaveBeenCalledWith("git_wait", { vaultPath: "/repo" });
  expect(result.current).toBeNull();

  answers({ waiting: [{ doing: "commit", behind: null }] });
  await later(1_000);
  expect(result.current).toEqual({ waiting: ["commit"], behind: "elsewhere" });

  end();
  await act(() => change);
  expect(result.current).toBeNull();
  const asked = app.invoke.mock.calls.length;
  await later(5_000);
  expect(app.invoke).toHaveBeenCalledTimes(asked);
});

it("says nothing of a change that is done at once, and hands its failure on", async () => {
  await expect(inTurn("/repo", "file", () => Promise.reject(new Error("act-busy")))).rejects.toThrow("act-busy");
  await later(5_000);
  expect(app.invoke).not.toHaveBeenCalled();
});

const vaultPath = "/repo";
const everyWait = (["settings", "recheck", "fix"] as const).map((doing) => ({ doing, behind: "commit" as const }));
it.each<[string, Doing, () => Promise<unknown>]>([
  ["git_init", "settings", () => gitInit(vaultPath)],
  ["git_init_project", "settings", () => gitInitProject(vaultPath, "atlas")],
  ["git_recheck_commit", "recheck", () => gitRecheckCommit({ vaultPath, roundId: "r", passId: "p", expectedHead: "a", message: "m", documents: [] })],
  ["git_recheck_undo", "recheck", () => gitRecheckUndo({ vaultPath, runCommit: "a", paths: [], message: "m" })],
  ["workarounds_fix_start", "fix", () => startWorkaroundFix(vaultPath, "place" as never, "queue-microtask" as never)],
])("says what %s waits for", async (command, doing, press) => {
  const { result } = renderHook(() => useTurnWait(vaultPath));
  let end: () => void = () => {};
  app.invoke.mockImplementation(invokeOf({ git_wait: () => ({ waiting: everyWait }) }, (asked) => {
    expect(asked).toBe(command);
    return new Promise<void>((resolve) => { end = resolve; });
  }));
  const pressed = press();
  await later(200);
  expect(result.current).toEqual({ waiting: [doing], behind: "commit" });
  end();
  await act(async () => void (await pressed));
  expect(result.current).toBeNull();
});
