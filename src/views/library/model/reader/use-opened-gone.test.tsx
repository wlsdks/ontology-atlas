import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import type { LibrarySelection } from "../library-selection";
import { useOpenedGone } from "./use-opened-gone";

const opened = { kind: "wiki", slug: "wiki/hours" } as const satisfies LibrarySelection;

function open(isHeld = false) {
  const [onGone, show] = [vi.fn(), vi.fn()];
  const titled = (title: string | null) => ({ opened, title, isHeld, reading: false, onGone, t: ((key: string) => key) as never, toast: { show } as never });
  const { rerender } = renderHook(useOpenedGone, { initialProps: titled("Opening hours") });
  return { leavesFolder: () => rerender(titled(null)), onGone, show };
}

it("says an open page is gone, and goes home", () => {
  const { leavesFolder, onGone, show } = open();
  leavesFolder();
  expect(onGone).toHaveBeenCalledTimes(1);
  expect(show).toHaveBeenCalledWith("wikiIndex.pageGone", "info", undefined, { offer: "document:wiki/hours" });
});

it("stays with a page whose editor holds words", () => {
  const { leavesFolder, onGone } = open(true);
  leavesFolder();
  expect(onGone).not.toHaveBeenCalled();
});
