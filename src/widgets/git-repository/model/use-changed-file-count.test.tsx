import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const gitChangedFileCount = vi.hoisted(() => vi.fn());
vi.mock("@/shared/lib/git/tauri-git", () => ({ gitChangedFileCount }));

import { lookAtGitAgain } from "@/shared/lib/open-vault/git-look";

import { refreshChangedFileCount, useChangedFileCount, useKnownChangedFileCount } from "./use-changed-file-count";

describe("useChangedFileCount", () => {
  beforeEach(() => {
    gitChangedFileCount.mockReset();
  });

  it("counts the changed files, and asks again when the folder or the window says so", async () => {
    gitChangedFileCount.mockResolvedValue(2);
    const { result, rerender } = renderHook(({ stamp }) => useChangedFileCount("/a", stamp), { initialProps: { stamp: 1 } });
    await waitFor(() => expect(result.current).toBe(2));

    gitChangedFileCount.mockResolvedValue(3);
    rerender({ stamp: 2 });
    await waitFor(() => expect(result.current).toBe(3));

    gitChangedFileCount.mockResolvedValue(0);
    act(() => void window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(result.current).toBe(0));
  });

  it("counts again after a commit made elsewhere while the window keeps the focus", async () => {
    gitChangedFileCount.mockResolvedValue(7);
    const { result } = renderHook(() => useChangedFileCount("/committed", 1));
    await waitFor(() => expect(result.current).toBe(7));

    gitChangedFileCount.mockResolvedValue(0);
    act(() => void lookAtGitAgain());
    await waitFor(() => expect(result.current).toBe(0));
  });

  it("keeps the last number while Git cannot answer", async () => {
    gitChangedFileCount.mockResolvedValue(30);
    const { result } = renderHook(() => useChangedFileCount("/locked", 1));
    await waitFor(() => expect(result.current).toBe(30));

    gitChangedFileCount.mockResolvedValue(null);
    await act(() => refreshChangedFileCount("/locked"));
    expect(result.current).toBe(30);

    gitChangedFileCount.mockRejectedValue(new Error("timed out"));
    await act(() => refreshChangedFileCount("/locked"));
    expect(result.current).toBe(30);
  });

  it("runs one read at a time, and one more for all who asked meanwhile", async () => {
    const answers: ((value: number) => void)[] = [];
    gitChangedFileCount.mockImplementation(() => new Promise((resolve) => { answers.push(resolve); }));
    const { result, rerender } = renderHook(({ stamp }) => useChangedFileCount("/b", stamp), { initialProps: { stamp: 1 } });
    for (let stamp = 2; stamp < 12; stamp += 1) rerender({ stamp });
    const asked = refreshChangedFileCount("/b");
    expect(answers).toHaveLength(1);

    await act(async () => answers[0]?.(4));
    expect(answers).toHaveLength(2);
    await act(async () => {
      answers[1]?.(0);
      await asked;
    });
    expect(result.current).toBe(0);

    rerender({ stamp: 12 });
    expect(answers).toHaveLength(3);
    await act(async () => answers[2]?.(1));
    expect(result.current).toBe(1);
  });

  it("asks nothing in a hidden window, and once when it is shown", async () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    gitChangedFileCount.mockResolvedValue(5);
    const { result, rerender } = renderHook(({ stamp }) => useChangedFileCount("/hidden", stamp), { initialProps: { stamp: 1 } });
    rerender({ stamp: 2 });
    expect(gitChangedFileCount).not.toHaveBeenCalled();

    visibility.mockReturnValue("visible");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() => expect(result.current).toBe(5));
    expect(gitChangedFileCount).toHaveBeenCalledTimes(1);
    visibility.mockRestore();
  });

  it("is unknown, and drawn as nothing, for a folder outside a repository or without an app folder", async () => {
    gitChangedFileCount.mockResolvedValue(null);
    const { result } = renderHook(() => ({ rail: useChangedFileCount("/c", 1), known: useKnownChangedFileCount("/c") }));
    await act(async () => undefined);
    expect(result.current).toEqual({ rail: 0, known: null });
    expect(renderHook(() => useChangedFileCount(null, 1)).result.current).toBe(0);
  });
});
