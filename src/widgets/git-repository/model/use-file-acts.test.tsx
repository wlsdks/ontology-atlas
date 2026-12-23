import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { fileActs } from "./file-acts";
import { useFileActs } from "./use-file-acts";

const git = vi.hoisted(() => ({ ask: vi.fn(), discard: vi.fn() }));
vi.mock("@/shared/lib/git/repository/discard", async (importOriginal) => ({
  ...(await importOriginal<object>()), gitDiscardAsk: git.ask, gitDiscard: git.discard, gitHeldTexts: async () => [],
}));

/** Rust discards a file only in the state it is asked about, so the page must not send a newer one. */
it("discards the file in the state the question was asked about, also after another folder was open", async () => {
  git.ask.mockResolvedValue({ state: "asks", held: true, instead: null });
  git.discard.mockResolvedValue({ state: "changed" });
  const page = renderHook(({ folder }) => useFileActs(folder, async () => undefined), { initialProps: { folder: "/one" } });
  await act(async () => page.result.current.ask({ path: "a.ts", oldPath: null, stamp: "as asked" }, "modified", 0));

  await act(async () => page.rerender({ folder: "/two" }));
  expect(page.result.current.asked).toBeNull();
  await act(async () => page.result.current.discard(0, null));
  expect(git.discard).not.toHaveBeenCalled();

  await act(async () => page.rerender({ folder: "/one" }));
  expect(page.result.current.asked).not.toBeNull();
  await act(async () => page.result.current.discard(0, null));
  expect(git.discard).toHaveBeenCalledExactlyOnceWith("/one", expect.objectContaining({ path: "a.ts", stamp: "as asked" }));
  expect(fileActs.of("/one")).toMatchObject({ asked: null, said: { kind: "notDiscarded", why: { state: "changed" } } });
});
