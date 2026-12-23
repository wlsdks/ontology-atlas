import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { clearArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory-store";

import recorded from "../../../../tests/fixtures/git-screen/git_repository_changes.json";
import type { RepositoryRead } from "./read-changes";
import { useRepositoryChanges } from "./use-repository-changes";

const read = vi.hoisted(() => vi.fn<() => Promise<unknown>>());
vi.mock("./read-repository", () => ({ readRepository: read }));

const merging = { ...recorded.find((each) => each.state === "every kind")!.answer, operation: "merge", stopped: null } as unknown as RepositoryRead;
const over: RepositoryRead = { ...merging, operation: null, head: "the merge" };

afterEach(() => {
  read.mockReset();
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
