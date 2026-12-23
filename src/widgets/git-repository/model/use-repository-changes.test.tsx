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

it("shows a merge that ended elsewhere only when the bar can show it too", async () => {
  read.mockResolvedValue(merging);
  const land = vi.fn();
  let answerBar = () => {};
  const readBar = vi.fn(() => new Promise<{ land: () => void }>((resolve) => (answerBar = () => resolve({ land }))));
  const { result } = renderHook(() => useRepositoryChanges("/repo", readBar));
  await act(async () => {});
  expect(result.current.read.shown).toBe(merging);
  expect(readBar).not.toHaveBeenCalled();

  read.mockResolvedValue(over);
  await act(async () => void window.dispatchEvent(new Event("focus")));
  expect(readBar).toHaveBeenCalledOnce();
  expect(result.current.read.shown).toBe(merging);
  expect(land).not.toHaveBeenCalled();
  await act(async () => answerBar());
  expect(land).toHaveBeenCalledOnce();
  expect(result.current.read.shown).toBe(over);
});
