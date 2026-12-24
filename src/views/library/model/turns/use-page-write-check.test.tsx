import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PageJudgement, PageWriteRequest, PageWriteVerdict } from "@/features/library";

import { PAGE_CHECK_LIMIT_MS } from "../../lib/turns/check-in-time";
import { usePageWriteCheck } from "./use-page-write-check";

const ROOT = "/vault";
const write = (content: string): PageWriteRequest => ({ filePath: `${ROOT}/wiki/plan.md`, rawInput: { content }, toolKind: "edit" });
const verdictOf = (text: string, ok = true): PageWriteVerdict => ({ path: "wiki/plan.md", ok, problems: [], text, before: null });
const checking = { state: "checking" };
const unchecked = { state: "unchecked" };
const checked = (ok = true) => ({ state: "checked", ok, problems: [] });

interface Asked {
  request: PageWriteRequest;
  answer: (verdict: PageJudgement) => void;
  fail: (error: Error) => void;
}

function deferredJudge() {
  const waiting: Asked[] = [];
  const judge = vi.fn((_root: string, request: PageWriteRequest) => new Promise<PageJudgement>((answer, fail) => waiting.push({ request, answer, fail })));
  return { judge, waiting };
}

afterEach(() => { vi.useRealTimers(); });

describe("the permission card's page-write check", () => {
  it("asks once per request, says it is checking until the answer, then gives it", async () => {
    const { judge, waiting } = deferredJudge();
    const { result } = renderHook(() => usePageWriteCheck(ROOT, "folder-1", judge));
    expect(result.current(write("a"))).toEqual(checking);
    expect(result.current(write("a"))).toEqual(checking);
    expect(judge).toHaveBeenCalledTimes(1);
    await act(async () => waiting[0]!.answer(verdictOf("a")));
    expect(result.current(write("a"))).toEqual(checked());
    expect(judge).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["the check fails", (asked: Asked) => asked.fail(new Error("folder-unreadable"))],
    ["the text the write leaves cannot be known", (asked: Asked) => asked.answer(null)],
  ])("ends as not checked when %s", async (_why, end) => {
    const { judge, waiting } = deferredJudge();
    const { result } = renderHook(() => usePageWriteCheck(ROOT, "folder-1", judge));
    result.current(write("a"));
    await act(async () => end(waiting[0]!));
    expect(result.current(write("a"))).toEqual(unchecked);
  });

  it("ends as not checked when no answer comes in time, however often the folder changes meanwhile", async () => {
    vi.useFakeTimers();
    const { judge } = deferredJudge();
    const { result, rerender } = renderHook(({ folder }) => usePageWriteCheck(ROOT, folder, judge), { initialProps: { folder: 0 } });
    result.current(write("a"));
    for (let folder = 1; folder <= 4; folder += 1) {
      await act(async () => { await vi.advanceTimersByTimeAsync(PAGE_CHECK_LIMIT_MS / 5); });
      rerender({ folder });
      expect(result.current(write("a"))).toEqual(checking);
    }
    expect(judge).toHaveBeenCalledTimes(5);
    await act(async () => { await vi.advanceTimersByTimeAsync(PAGE_CHECK_LIMIT_MS / 5); });
    expect(result.current(write("a"))).toEqual(unchecked);
  });

  it("drops the answer to a request the card no longer shows", async () => {
    const { judge, waiting } = deferredJudge();
    const { result } = renderHook(() => usePageWriteCheck(ROOT, "folder-1", judge));
    result.current(write("a"));
    result.current(write("b"));
    await act(async () => waiting[0]!.answer(verdictOf("a")));
    expect(result.current(write("b"))).toEqual(checking);
    await act(async () => waiting[1]!.answer(verdictOf("b")));
    expect(result.current(write("b"))).toEqual(checked());
  });

  it("checks a second request with the same text for itself, since the page may have changed between them", async () => {
    const { judge, waiting } = deferredJudge();
    const { result } = renderHook(() => usePageWriteCheck(ROOT, "folder-1", judge));
    const [first, second, elsewhere] = [{ requestId: 0 }, { requestId: 1 }, { requestId: 1, sessionId: "s-2" }].map((id) => ({ ...write("a"), ...id }));
    result.current(first);
    await act(async () => waiting[0]!.answer(verdictOf("a")));
    expect(result.current(first)).toEqual(checked());
    expect(result.current(second)).toEqual(checking);
    await act(async () => waiting[1]!.answer(verdictOf("a", false)));
    expect(result.current(second)).toEqual(checked(false));
    expect(result.current(elsewhere)).toEqual(checking);
    expect(judge).toHaveBeenCalledTimes(3);
  });

  it("asks again when the folder changes and keeps the last answer shown until the new one comes", async () => {
    const { judge, waiting } = deferredJudge();
    const { result, rerender } = renderHook(({ folder }) => usePageWriteCheck(ROOT, folder, judge), { initialProps: { folder: "folder-1" } });
    result.current(write("a"));
    await act(async () => waiting[0]!.answer(verdictOf("a")));
    rerender({ folder: "folder-2" });
    expect(result.current(write("a"))).toEqual(checked());
    expect(judge).toHaveBeenCalledTimes(2);
    await act(async () => waiting[1]!.answer(verdictOf("a", false)));
    expect(result.current(write("a"))).toEqual(checked(false));
  });

  it.each([
    ["spells the page's path another way", { filePath: `${ROOT}//wiki/plan.md` }, `${ROOT}//wiki/plan.md`],
    ["names the page only in its own list", { filePath: null, statedPaths: [`${ROOT}/wiki/plan.md`] }, `${ROOT}/wiki/plan.md`],
  ])("waits for the check of a request that %s", async (_what, change, filePath) => {
    const { judge, waiting } = deferredJudge();
    const { result } = renderHook(() => usePageWriteCheck(ROOT, "folder-1", judge));
    expect(result.current({ ...write("a"), ...change })).toEqual(checking);
    expect(waiting[0]!.request).toEqual({ ...write("a"), filePath });
  });

  it.each([
    ["a move into the wiki", { toolKind: "move" }],
    ["an edit of several files", { statedPaths: [`${ROOT}/wiki/plan.md`, `${ROOT}/notes/plan.md`] }],
  ])("says at once that %s is not checked", (_what, change) => {
    const { judge } = deferredJudge();
    const { result } = renderHook(() => usePageWriteCheck(ROOT, "folder-1", judge));
    expect(result.current({ ...write("a"), ...change })).toEqual(unchecked);
    expect(judge).not.toHaveBeenCalled();
  });

  it("ends the wait with nothing to say when the disk keeps the named folder apart from the wiki", async () => {
    const { judge, waiting } = deferredJudge();
    const { result } = renderHook(() => usePageWriteCheck(ROOT, "folder-1", judge));
    const request = { ...write("a"), filePath: `${ROOT}/Wiki/plan.md` };
    expect(result.current(request)).toEqual(checking);
    await act(async () => waiting[0]!.answer("elsewhere"));
    expect(result.current(request)).toBeNull();
  });

  it.each([
    ["a read", { toolKind: "read" }],
    ["a deletion", { toolKind: "delete" }],
    ["a file outside the wiki", { filePath: `${ROOT}/notes/plan.md` }],
  ])("has no check to wait for on %s, and asks nothing", (_what, change) => {
    const { judge } = deferredJudge();
    const { result } = renderHook(() => usePageWriteCheck(ROOT, "folder-1", judge));
    expect(result.current({ ...write("a"), ...change })).toBeNull();
    expect(judge).not.toHaveBeenCalled();
  });
});
