import { fireEvent, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useKeptReadingPlace, useReaderLanding } from "./reading-place";

function readTo(folder: string, slug: string, top: number) {
  const scroller = document.createElement("div");
  const { unmount } = renderHook(() => useKeptReadingPlace(folder, slug, { current: scroller }));
  scroller.scrollTop = top;
  fireEvent.scroll(scroller);
  unmount();
}

const landing = (folder: string | null, slug: string) => renderHook(() => useReaderLanding(folder, { kind: "wiki", slug })).result.current.current;

describe("the page being read", () => {
  it("is come back to at the line it was left at, and no other page or folder is", () => {
    readTo("/work/shop", "wiki/refunds", 700);
    expect(landing("/work/shop", "wiki/refunds")).toEqual({ slug: "wiki/refunds", top: 700 });
    expect(landing("/work/shop", "wiki/orders")).toBeNull();
    expect(landing("/work/bank", "wiki/refunds")).toBeNull();
    expect(landing(null, "wiki/refunds")).toBeNull();
  });
});
