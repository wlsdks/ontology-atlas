import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clearArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory-store";

import recorded from "../../../../tests/fixtures/git-screen/git_repository_changes.json";
import type { ReadOf } from "@/tests/helpers/late-read";

import type { RepositoryRead } from "./read-changes";
import { useChangingWorktrees } from "./open-worktree-look";
import { refreshChangedFileCount } from "./use-changed-file-count";
import { useRepositoryChanges } from "./use-repository-changes";

const read = vi.hoisted(() => vi.fn<() => Promise<unknown>>());
vi.mock("./read-repository", () => ({ readRepository: read }));
const look = vi.hoisted(() => vi.fn<ReadOf<"work_status_open_worktree">>(async () => null));
const pause = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/shared/lib/work-status/tauri-work-status", async () => ({
  ...(await import("@/tests/helpers/late-read")).asReplies({ readOpenWorktree: look }),
  setFilePulseRead: async () => {},
  pauseFilePulse: pause,
}));

const count = vi.hoisted(() => vi.fn<() => Promise<number | null>>(async () => null));
vi.mock("@/shared/lib/git/tauri-git", async (original) => ({ ...(await original<object>()), gitChangedFileCount: count }));

const merging = { ...recorded.find((each) => each.state === "every kind")!.answer, operation: "merge", stopped: null } as unknown as RepositoryRead;
const over: RepositoryRead = { ...merging, operation: null, head: "the merge" };

afterEach(() => {
  read.mockReset();
  count.mockReset().mockResolvedValue(null);
  clearArrivalMemory();
});

it("has the bar read for files that moved by themselves, and shows both at once", async () => {
  read.mockResolvedValue(merging);
  const land = vi.fn();
  let answerBar = () => {};
  const readBar = vi.fn(() => new Promise<{ land: () => void }>((resolve) => (answerBar = () => resolve({ land }))));
  const visit = async () => {
    const hook = renderHook(() => useRepositoryChanges("/repo", readBar));
    await act(async () => {});
    return hook;
  };
  const first = await visit();
  expect(first.result.current.read.shown).toBe(merging);
  expect(readBar).not.toHaveBeenCalled();

  first.unmount();
  read.mockResolvedValue(over);
  const { result } = await visit();
  expect(readBar).toHaveBeenCalledOnce();
  expect(result.current.read.shown).toBe(merging);
  expect(land).not.toHaveBeenCalled();
  await act(async () => answerBar());
  expect(land).toHaveBeenCalledOnce();
  expect(result.current.read.shown).toBe(over);
});

it.each([
  ["held for the pointer", {}],
  ["kept under a short lock", { lock: { file: ".git/index.lock", forSeconds: 0 } }],
])("shows what a fetch brought beside rows %s, which tell of the same commit", async (_, also) => {
  read.mockResolvedValue(merging);
  const land = vi.fn();
  const { result } = renderHook(() => useRepositoryChanges("/repo", async () => ({ land })));
  await act(async () => {});
  const list = document.createElement("div");
  act(() => void result.current.listRef(list));
  list.dispatchEvent(new Event("pointerenter"));

  read.mockResolvedValue({ ...merging, rows: merging.rows.slice(1), ...also });
  await act(async () => void result.current.refresh());
  expect(result.current.read.shown).toBe(merging);
  expect(land).toHaveBeenCalledOnce();
});

it("settles an act whose read another act overtook only with the read that follows it", async () => {
  read.mockResolvedValue(merging);
  const { result } = renderHook(() => useRepositoryChanges("/repo", async () => ({ land: () => {} })));
  await act(async () => {});
  const answers: Array<() => void> = [];
  read.mockImplementation(() => new Promise((resolve) => answers.push(() => resolve(over))));
  const settled: string[] = [];
  const press = (name: string) => act(async () => void result.current.refresh(true).then(() => settled.push(name)));
  await press("push");
  await press("read again");
  await act(async () => answers.shift()!());
  expect(settled).toEqual([]);
  expect(result.current.read.shown).toBe(merging);
  // And again while that one is under way.
  await press("fetch");
  await act(async () => answers.shift()!());
  expect(settled).toEqual([]);
  await act(async () => answers.shift()!());
  expect(settled.toSorted()).toEqual(["fetch", "push", "read again"]);
  expect(result.current.read.shown).toBe(over);
  expect(answers).toHaveLength(0);
});

it("reads at once after an act and shows files and bar only when its words have stood, one read more where another act overtook it", async () => {
  read.mockResolvedValue(merging);
  const land = vi.fn();
  const { result } = renderHook(() => useRepositoryChanges("/repo", async () => ({ land })));
  await act(async () => {});
  read.mockClear().mockResolvedValue(over);
  let haveStood = () => {};
  const words = new Promise<void>((resolve) => (haveStood = resolve));
  const settled = vi.fn();
  await act(async () => void result.current.refresh(true, words).then(settled));
  expect(read).toHaveBeenCalledOnce();
  expect(result.current.read.shown).toBe(merging);
  expect(land).not.toHaveBeenCalled();
  await act(async () => void result.current.refresh(true));
  await act(async () => haveStood());
  expect(read).toHaveBeenCalledTimes(2);
  expect(result.current.read.shown).toBe(over);
  expect(land).toHaveBeenCalledOnce();
  expect(settled).toHaveBeenCalledOnce();
});

it("lands nothing that waited for the pointer once the list is gone, and the next read has it", async () => {
  read.mockResolvedValue(merging);
  const land = vi.fn();
  const { result } = renderHook(() => useRepositoryChanges("/repo", async () => ({ land })));
  await act(async () => {});
  const list = document.createElement("div");
  let goes: void | (() => void);
  act(() => void (goes = result.current.listRef(list)));
  list.dispatchEvent(new Event("pointerenter"));
  read.mockResolvedValue({ ...over, rows: over.rows.slice(1) });
  await act(async () => void result.current.refresh());
  land.mockClear();
  act(() => goes!());
  expect(land).not.toHaveBeenCalled();
  expect(result.current.read.shown).toBe(merging);
  await act(async () => void result.current.refresh());
  expect(land).toHaveBeenCalledOnce();
  expect(result.current.read.shown?.head).toBe("the merge");
});

describe("while nothing changes", () => {
  const quiet = { ...merging, operation: null, lock: null, tookMs: 80 } as RepositoryRead;
  const told = { stamp: "s1", watchedSinceAt: new Date(0).toISOString() as string | null, lastChangeAt: null as string | null, changingWorktreeIds: [] as string[] };
  let now: typeof told | null;
  const bar = vi.fn(async () => ({ land: () => {} }));
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  const open = async (folder = "/repo") => {
    const hook = renderHook(() => useRepositoryChanges(folder, bar));
    // The first read began before anything was told, so one more follows it at the old pace.
    await pass(15_000);
    read.mockClear();
    bar.mockClear();
    return hook;
  };

  const see = (state: DocumentVisibilityState) => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
    document.dispatchEvent(new Event("visibilitychange"));
  };
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    see("visible");
    now = told;
    look.mockReset().mockImplementation(async () => now);
    read.mockResolvedValue(quiet);
    bar.mockClear();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("reads a watched worktree ten times in ten minutes", async () => {
    await open();
    await pass(10 * 60_000);
    expect(read.mock.calls.length).toBeGreaterThanOrEqual(9);
    expect(read.mock.calls.length).toBeLessThanOrEqual(10);
    expect(bar).not.toHaveBeenCalled();
  });

  it.each([
    ["nobody watches", { ...told, watchedSinceAt: null }],
    ["nothing can be told", null],
  ])("reads every ten seconds where %s, with at most two looks a read", async (_, answer) => {
    now = answer;
    await open();
    look.mockClear();
    await pass(10 * 60_000);
    expect(read.mock.calls.length).toBeGreaterThan(50);
    expect(look.mock.calls.length).toBeLessThanOrEqual(read.mock.calls.length * 2 + 1);
  });

  it("shows a saved file within one look, and a push made in a terminal with the bar", async () => {
    await open();
    await pass(12_000);
    now = { ...told, lastChangeAt: new Date().toISOString() };
    await pass(2_100);
    expect(read).toHaveBeenCalledTimes(1);
    expect(bar).not.toHaveBeenCalled();

    await pass(12_000);
    now = { ...now, stamp: "s2" };
    await pass(2_100);
    expect(read).toHaveBeenCalledTimes(2);
    expect(bar).toHaveBeenCalledTimes(1);
  });

  it("tells in which worktrees files change, and of none once other windows hide the page", async () => {
    await open();
    const { result } = renderHook(() => useChangingWorktrees("/repo"));
    now = { ...told, changingWorktreeIds: ["there"] };
    await pass(2_100);
    expect(result.current).toEqual(["there"]);
    act(() => see("hidden"));
    expect(result.current).toEqual([]);
  });

  it("returns to ten seconds when the watcher reports an error", async () => {
    await open();
    await pass(30_000);
    expect(read).not.toHaveBeenCalled();
    now = { ...told, watchedSinceAt: null };
    await pass(60_000);
    expect(read.mock.calls.length).toBeGreaterThanOrEqual(5);
  });

  it("returns to ten seconds once a read finds a file the watcher never told of", async () => {
    await open("/lost");
    read.mockResolvedValue({ ...quiet, rows: [{ path: "lost.txt" }] } as RepositoryRead);
    await pass(80_000);
    read.mockClear();
    await pass(60_000);
    expect(read.mock.calls.length).toBeGreaterThanOrEqual(5);
  });

  const other = { ...quiet, rows: [{ path: "other.txt" }] } as RepositoryRead;

  it("goes on believing the watcher after a commit made here", async () => {
    const { result } = await open();
    await pass(30_000);
    read.mockResolvedValue(other);
    now = { ...told, stamp: "s2" };
    await act(async () => void result.current.refresh(true));
    await pass(30_000);
    read.mockClear();
    await pass(5 * 60_000);
    expect(read.mock.calls.length).toBeLessThanOrEqual(6);
  });

  it("goes on believing the watcher after files changed while the page was hidden", async () => {
    const { result } = await open();
    await pass(30_000);
    act(() => see("hidden"));
    await pass(60_000);
    read.mockResolvedValue(other);
    now = { ...told, watchedSinceAt: new Date(Date.now() + 1).toISOString() };
    await act(async () => void result.current.refresh());
    await pass(30_000);
    read.mockClear();
    await pass(5 * 60_000);
    expect(read.mock.calls.length).toBeLessThanOrEqual(6);
  });

  it("goes on doubting a watcher that missed a change when the page is opened again", async () => {
    const first = await open("/loses");
    read.mockResolvedValue(other);
    await pass(80_000);
    first.unmount();
    await open("/loses");
    await pass(60_000);
    expect(read.mock.calls.length).toBeGreaterThanOrEqual(5);
  });

  it("has the bar read after a push though the files were read without it since", async () => {
    await open();
    now = { ...told, stamp: "s2" };
    await pass(4_100);
    // The rail counts another file before the push is ten seconds old, so the files are read alone.
    count.mockResolvedValue(quiet.total + 1);
    await act(() => refreshChangedFileCount("/repo"));
    expect(read).toHaveBeenCalled();
    expect(bar).not.toHaveBeenCalled();
    count.mockResolvedValue(quiet.total);
    await act(() => refreshChangedFileCount("/repo"));
    await pass(15_000);
    expect(bar).toHaveBeenCalled();
  });

  it.each([["watched", told], ["unwatched", { ...told, watchedSinceAt: null }]])("reads a worktree %s on after the clock was set back", async (_, answer) => {
    now = answer;
    await open();
    vi.setSystemTime(Date.now() - 24 * 60 * 60_000);
    await pass(60_000);
    expect(read).toHaveBeenCalled();
  });

  it("asks nothing while the page is hidden, has the watcher ended, and asks again once it is seen", async () => {
    await open();
    look.mockClear();
    pause.mockClear();
    act(() => see("hidden"));
    await pass(10 * 60_000);
    expect([look.mock.calls.length, read.mock.calls.length, pause.mock.calls.length]).toEqual([0, 0, 1]);
    act(() => see("visible"));
    await pass(1_000);
    expect(read).toHaveBeenCalled();
    await pass(2_100);
    expect(look).toHaveBeenCalled();
  });

  it("goes on telling where files change while another program has the keyboard", async () => {
    await open();
    const { result } = renderHook(() => useChangingWorktrees("/repo"));
    act(() => void window.dispatchEvent(new Event("blur")));
    now = { ...told, changingWorktreeIds: ["there"] };
    await pass(2_100);
    expect(result.current).toEqual(["there"]);
  });
});
