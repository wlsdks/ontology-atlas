import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const gitRepositoryHistory = vi.hoisted(() => vi.fn());
vi.mock("@/shared/lib/git/repository/history", () => ({ gitRepositoryHistory }));

import { usePastCommits } from "./use-past-commits";

const searchFor = (vault: string) =>
  renderHook(({ typed }) => usePastCommits(vault, { id: null, head: "head" }, typed, 0, true, () => {}), { initialProps: { typed: "" } });

beforeEach(() => {
  gitRepositoryHistory.mockReset();
  gitRepositoryHistory.mockImplementation((_vault: string, { query }: { query: string | null }) =>
    Promise.resolve({ from: "head", more: false, commits: [{ hash: query ?? "head" }] }));
});

it("tells what a search found once it is answered", async () => {
  const { result, rerender } = searchFor("/told");
  rerender({ typed: "fix" });
  const tell = vi.fn();
  act(() => result.current.whenFound(tell));
  await waitFor(() => expect(tell).toHaveBeenCalledTimes(1));
  expect(tell.mock.calls[0]![0].query).toBe("fix");
});

it("waits no longer once the person types on, also when they come back to the same words", async () => {
  const { result, rerender } = searchFor("/typed-on");
  rerender({ typed: "fix" });
  const tell = vi.fn();
  act(() => result.current.whenFound(tell));
  rerender({ typed: "fixe" });
  rerender({ typed: "fix" });
  await waitFor(() => expect(result.current.shown?.query).toBe("fix"));
  expect(tell).not.toHaveBeenCalled();
});
