import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const app = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("@/shared/lib/atlas-client/call", () => ({ call: app.call }));

import { inTurn, useTurnWait } from "./turn-wait";

const answers = (value: unknown) => app.call.mockResolvedValue({ kind: "ok", value });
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
  answers({ waiting: ["recheck"], behind: "commit" });
  await later(200);
  expect(app.call).toHaveBeenCalledWith("git_wait", { vaultPath: "/repo" });
  expect(result.current).toBeNull();

  answers({ waiting: ["commit"], behind: null });
  await later(1_000);
  expect(result.current).toEqual({ waiting: ["commit"], behind: "elsewhere" });

  end();
  await act(() => change);
  expect(result.current).toBeNull();
  const asked = app.call.mock.calls.length;
  await later(5_000);
  expect(app.call).toHaveBeenCalledTimes(asked);
});

it("says nothing of a change that is done at once, and hands its failure on", async () => {
  await expect(inTurn("/repo", "file", () => Promise.reject(new Error("act-busy")))).rejects.toThrow("act-busy");
  await later(5_000);
  expect(app.call).not.toHaveBeenCalled();
});
