import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PageWriteRequest, PageWriteVerdict } from "@/features/library";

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
  answer: (verdict: PageWriteVerdict | null) => void;
  fail: (error: Error) => void;
}

function deferredJudge() {
  const waiting: Asked[] = [];
  const judge = vi.fn((_root: string, request: PageWriteRequest) => new Promise<PageWriteVerdict | null>((answer, fail) => waiting.push({ request, answer, fail })));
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
