import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LibraryUiModel } from "@/features/library";
import { useLibraryIndexColumn } from "./use-library-index-column";

let report: (() => void) | null = null;

beforeEach(() => {
  report = null;
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { report = callback; }
    observe() {}
    disconnect() {}
  });
});
afterEach(() => vi.unstubAllGlobals());

const model = { sources: [], wikiPages: [] } as unknown as LibraryUiModel;

function reader(width: number): HTMLDivElement {
  const el = document.createElement("div");
  el.getBoundingClientRect = () => ({ width }) as DOMRect;
  return el;
}

describe("the index column's fold", () => {
  it("opens already folded beside a narrow reader, and moves only once the browser has laid that out", async () => {
    const { result } = renderHook(() => useLibraryIndexColumn({ segment: "sources", model, holdsStrandedWords: false }));
    act(() => result.current.setReaderEl(reader(300)));
    expect(result.current.indexFolded).toBe(true);
    expect(result.current.foldMoves).toBe(false);
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    expect(result.current.foldMoves).toBe(false);
    act(() => report?.());
    expect(result.current.foldMoves).toBe(true);
  });
});
