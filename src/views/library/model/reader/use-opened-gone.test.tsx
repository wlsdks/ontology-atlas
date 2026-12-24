import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import type { VaultDoc } from "@/entities/docs-vault";
import type { LibrarySelection } from "../library-selection";
import { useOpenedGone } from "./use-opened-gone";

const page = (slug: string, mtime = 5) => ({ slug, title: "Opening hours", mtime, frontmatter: {} }) as unknown as VaultDoc;
const opened = { kind: "wiki", slug: "wiki/hours" } as const satisfies LibrarySelection;

function open() {
  const [onMoved, onGone, show] = [vi.fn(), vi.fn(), vi.fn()];
  const with_ = (documents: VaultDoc[]) => {
    const held = documents.find((doc) => doc.slug === opened.slug) ?? null;
    return { opened, title: held?.title ?? null, page: held, documents, isHeld: false, reading: false, onMoved, onGone, t: ((key: string) => key) as never, toast: { show } as never };
  };
  const { rerender } = renderHook(useOpenedGone, { initialProps: with_([page("wiki/hours")]) });
  return { folderHolds: (...documents: VaultDoc[]) => rerender(with_(documents)), onMoved, onGone, show };
}

it("follows an open page to the name its file has now", () => {
  const { folderHolds, onMoved, onGone, show } = open();
  folderHolds(page("wiki/opening-hours"));
  expect(onMoved).toHaveBeenCalledWith("wiki/opening-hours");
  expect(onGone).not.toHaveBeenCalled();
  expect(show).not.toHaveBeenCalled();
});

it("says a page is gone, and goes home, when no other page is that one", () => {
  const { folderHolds, onMoved, onGone, show } = open();
  folderHolds(page("wiki/other", 9));
  expect(onMoved).not.toHaveBeenCalled();
  expect(onGone).toHaveBeenCalledTimes(1);
  expect(show).toHaveBeenCalledWith("wikiIndex.pageGone", "info", undefined, { offer: "document:wiki/hours" });
});
