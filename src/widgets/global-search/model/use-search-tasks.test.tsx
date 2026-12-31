import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { startedTask } from "@/shared/lib/started-work/started-work.fixture";

import { useSearchTasks } from "./use-search-tasks";

const list = vi.hoisted(() => vi.fn());
vi.mock("@/shared/lib/started-work/tauri-started-work-link", () => ({ startedWorkLink: { list } }));
beforeEach(() => void list.mockReset());

it("reads the tasks as the palette opens, the newest first, by the name the person gave", async () => {
  const older = { ...startedTask, id: "older", startedAt: 1, title: "refund" };
  list.mockResolvedValue({ is: "done", value: [older, { ...startedTask, name: "Login" }] });
  const { result, rerender } = renderHook(({ open }) => useSearchTasks(open), { initialProps: { open: false } });
  expect(list).not.toHaveBeenCalled();
  rerender({ open: true });
  await waitFor(() => expect(result.current.map(({ name }) => name)).toEqual(["Login", "refund"]));
  expect(result.current[0]).toMatchObject({ project: "shop", branch: "fix-login", address: { search: { task: startedTask.id } } });
  expect(list).toHaveBeenCalledTimes(1);
});

it("has none where there is no app or the read fails", async () => {
  list.mockResolvedValueOnce({ is: "refused", why: { is: "notSupportedHere" } }).mockRejectedValueOnce(new Error("no"));
  for (const _ of [1, 2]) {
    const { result, unmount } = renderHook(() => useSearchTasks(true));
    await Promise.resolve();
    expect(result.current).toEqual([]);
    unmount();
  }
});
