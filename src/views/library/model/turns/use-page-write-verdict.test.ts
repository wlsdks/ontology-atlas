// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { PageWriteRequest, PageWriteVerdict } from "@/features/library";

import { usePageWriteVerdict } from "./use-page-write-verdict";

const ROOT = "/vault";
const write = (content: string): PageWriteRequest => ({ filePath: `${ROOT}/wiki/plan.md`, rawInput: { content }, toolKind: "edit" });
const verdictOf = (text: string, ok = true): PageWriteVerdict => ({ path: "wiki/plan.md", ok, problems: [], text, before: null });

function deferredJudge() {
  const waiting: Array<{ request: PageWriteRequest; answer: (verdict: PageWriteVerdict | null) => void }> = [];
  const judge = vi.fn((_root: string, request: PageWriteRequest) => new Promise<PageWriteVerdict | null>((answer) => waiting.push({ request, answer })));
  return { judge, waiting };
}

describe("the permission card's page-write verdict", () => {
  it("asks once per request, shows nothing until the answer, then shows it", async () => {
    const { judge, waiting } = deferredJudge();
    const { result } = renderHook(() => usePageWriteVerdict(ROOT, "folder-1", judge));
    expect(result.current(write("a"))).toBeNull();
    expect(result.current(write("a"))).toBeNull();
    expect(judge).toHaveBeenCalledTimes(1);
    await act(async () => waiting[0]!.answer(verdictOf("a")));
    expect(result.current(write("a"))).toEqual(verdictOf("a"));
    expect(judge).toHaveBeenCalledTimes(1);
  });

  it("drops the answer to a request the card no longer shows", async () => {
    const { judge, waiting } = deferredJudge();
    const { result } = renderHook(() => usePageWriteVerdict(ROOT, "folder-1", judge));
    result.current(write("a"));
    result.current(write("b"));
    await act(async () => waiting[0]!.answer(verdictOf("a")));
    expect(result.current(write("b"))).toBeNull();
    await act(async () => waiting[1]!.answer(verdictOf("b")));
    expect(result.current(write("b"))).toEqual(verdictOf("b"));
  });

  it("asks again when the folder changes and keeps the last verdict shown until the new one comes", async () => {
    const { judge, waiting } = deferredJudge();
    const { result, rerender } = renderHook(({ folder }) => usePageWriteVerdict(ROOT, folder, judge), { initialProps: { folder: "folder-1" } });
    result.current(write("a"));
    await act(async () => waiting[0]!.answer(verdictOf("a")));
    rerender({ folder: "folder-2" });
    expect(result.current(write("a"))).toEqual(verdictOf("a"));
    expect(judge).toHaveBeenCalledTimes(2);
    await act(async () => waiting[1]!.answer(verdictOf("a", false)));
    expect(result.current(write("a"))?.ok).toBe(false);
  });

  it("gives no verdict and asks nothing for a read or a file outside the wiki", () => {
    const { judge } = deferredJudge();
    const { result } = renderHook(() => usePageWriteVerdict(ROOT, "folder-1", judge));
    expect(result.current({ ...write("a"), toolKind: "read" })).toBeNull();
    expect(result.current({ ...write("a"), filePath: `${ROOT}/notes/plan.md` })).toBeNull();
    expect(judge).not.toHaveBeenCalled();
  });
});
