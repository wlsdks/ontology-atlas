import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const gitDiff = vi.hoisted(() => vi.fn());
vi.mock("@/shared/lib/git/tauri-git", () => ({ gitDiff }));

import { publishUncommittedCount, useUncommittedCount } from "./use-uncommitted-count";

const edited = (count: number) => ({ files: Array.from({ length: count }, (_, i) => ({ path: `${i}.md` })) });

describe("useUncommittedCount", () => {
  beforeEach(() => {
    gitDiff.mockReset();
  });

  it("counts what git has not recorded, and asks again when the folder or the window says so", async () => {
    gitDiff.mockResolvedValue(edited(2));
    const { result, rerender } = renderHook(({ stamp }) => useUncommittedCount("/a", stamp), { initialProps: { stamp: 1 } });
    await waitFor(() => expect(result.current).toBe(2));

    gitDiff.mockResolvedValue(edited(3));
    rerender({ stamp: 2 });
    await waitFor(() => expect(result.current).toBe(3));

    gitDiff.mockResolvedValue(edited(0));
    act(() => void window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(result.current).toBe(0));
  });

  it("keeps the Git screen's newer answer over a read that started before the commit", async () => {
    let answer: (value: unknown) => void = () => undefined;
    gitDiff.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const { result } = renderHook(() => useUncommittedCount("/b", 1));
    act(() => publishUncommittedCount("/b", 0));
    await act(async () => answer(edited(4)));
    expect(result.current).toBe(0);
  });

  it("shows nothing for a folder outside a repository or without an app folder", async () => {
    gitDiff.mockRejectedValue(new Error("not a repository"));
    const { result } = renderHook(() => useUncommittedCount("/c", 1));
    await act(async () => undefined);
    expect(result.current).toBe(0);
    expect(renderHook(() => useUncommittedCount(null, 1)).result.current).toBe(0);
  });
});
