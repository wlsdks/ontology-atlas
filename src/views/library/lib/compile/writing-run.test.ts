import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { LibraryWorkEvent } from "@/features/library";

import { beginWritingRun, dropWritingRun, endWritingRun, observeWritingResult, observeWritingWork, takeWritingRun, useWritingRun } from "./writing-run";

const event = (kind: LibraryWorkEvent["kind"], ref: string): LibraryWorkEvent => ({
  id: ref, kind, phase: "active", at: 1, target: { kind: ref.startsWith("wiki/") ? "wiki" : "source", ref },
});

describe("what a run that writes pages remembers", () => {
  it("keeps the press's time when the agent takes the request, and follows its reads and writes", () => {
    const { result } = renderHook(() => useWritingRun("/a"));
    act(() => beginWritingRun("/a", ["sources/a.md"], 5));
    expect(result.current).toMatchObject({ since: 5, isTaken: false });
    act(() => {
      takeWritingRun("/a", ["sources/a.md"], 9);
      observeWritingWork("/a", event("read", "sources/a.md"));
      observeWritingResult("/a", { kind: "read", ref: "sources/a.md", isDone: true });
    });
    expect(result.current).toMatchObject({ since: 5, isTaken: true, hasWritten: false, now: { does: "reads", ref: "sources/a.md" } });
    act(() => observeWritingWork("/a", event("proposal", "wiki/a")));
    expect([...result.current!.open]).toEqual(["wiki/a"]);
    act(() => observeWritingResult("/a", { kind: "write", ref: "wiki/a", isDone: true }));
    expect([[...result.current!.open], [...result.current!.landed]]).toEqual([[], ["wiki/a"]]);
  });

  it("does not count the wiki's own files or a saved answer as pages", () => {
    const { result } = renderHook(() => useWritingRun("/b"));
    act(() => {
      beginWritingRun("/b", ["sources/a.md"], 5, true);
      for (const ref of ["wiki/_log", "wiki/answers/fees"]) observeWritingWork("/b", event("proposal", ref));
      observeWritingResult("/b", { kind: "write", ref: "wiki/_log", isDone: true });
    });
    expect(result.current).toMatchObject({ hasWritten: false, now: null });
  });

  it("keeps the ended run as it was until it is dropped, folder by folder", () => {
    const { result } = renderHook(() => ({ c: useWritingRun("/c"), d: useWritingRun("/d") }));
    act(() => {
      beginWritingRun("/c", ["sources/a.md"], 5, true);
      endWritingRun("/c", { how: "cancelled", stopReason: null, at: 7 });
      observeWritingWork("/c", event("proposal", "wiki/a"));
    });
    expect(result.current.c).toMatchObject({ hasWritten: false, end: { how: "cancelled" } });
    expect(result.current.d).toBeNull();
    act(() => dropWritingRun("/c"));
    expect(result.current.c).toBeNull();
  });

  it("goes on with the ended run's list when it writes what that run left, and starts its own for any other source", () => {
    const { result } = renderHook(() => useWritingRun("/e"));
    act(() => {
      beginWritingRun("/e", ["sources/a.md", "sources/b.md"], 5, true);
      observeWritingResult("/e", { kind: "write", ref: "wiki/a", isDone: true });
      endWritingRun("/e", { how: "cancelled", stopReason: null, at: 7 });
      beginWritingRun("/e", ["sources/b.md"], 9);
    });
    expect(result.current).toMatchObject({ sources: ["sources/a.md", "sources/b.md"], since: 9, end: null });
    expect([...result.current!.landed]).toEqual(["wiki/a"]);
    act(() => {
      endWritingRun("/e", { how: "completed", stopReason: null, at: 10 });
      beginWritingRun("/e", ["sources/c.md"], 11);
    });
    expect(result.current?.sources).toEqual(["sources/c.md"]);
  });
});
