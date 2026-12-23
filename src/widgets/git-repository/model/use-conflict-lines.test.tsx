import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import type { GitConflict } from "@/shared/lib/git/repository/merge";

import { fileOfConflict } from "./pane-file";
import { useConflictLines } from "./use-conflict-lines";

const git = vi.hoisted(() => ({ lines: vi.fn() }));
vi.mock("@/shared/lib/git/repository/merge", async (importOriginal) => ({ ...(await importOriginal<object>()), gitConflictLines: git.lines }));
vi.mock("./conflicts", async (importOriginal) => ({ ...(await importOriginal<object>()), showsText: () => true }));

it("asks once more for sides that could not be read, each time the list is read again, and never for those it has", async () => {
  const conflict = { path: "a.ts", stamp: "one" } as GitConflict;
  const near = [fileOfConflict(conflict, undefined)];
  const page = renderHook(({ readAtMs }) => useConflictLines("/repo", readAtMs), { initialProps: { readAtMs: 1 } });
  const answer = () => page.result.current.held.get("a.ts")?.answer;
  const unreadable = { path: "a.ts", stamp: "one", form: "none", why: "unreadable" };
  git.lines.mockResolvedValueOnce(null).mockResolvedValueOnce(unreadable).mockResolvedValue({ ...unreadable, form: "asItStands", lines: [], shown: 0, total: 0 });

  await act(async () => page.result.current.askNear(near));
  await waitFor(() => expect(answer()).toBeNull());
  expect(git.lines).toHaveBeenCalledTimes(1);
  await act(async () => page.rerender({ readAtMs: 2 }));
  expect(answer()).toEqual(unreadable);
  await act(async () => page.rerender({ readAtMs: 3 }));
  expect(answer()).toMatchObject({ form: "asItStands" });
  await act(async () => page.rerender({ readAtMs: 4 }));
  expect(git.lines).toHaveBeenCalledTimes(3);
});
