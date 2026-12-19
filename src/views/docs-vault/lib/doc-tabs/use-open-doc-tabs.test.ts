import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  docTabsStorageKey,
  readStoredActiveDocSlug,
  readStoredDocTabs,
  storeActiveDocSlug,
} from "./doc-tabs";
import { useOpenDocTabs } from "./use-open-doc-tabs";

const SOURCE = "server";
const KEY = docTabsStorageKey(SOURCE);

function seed(slugs: string[]) {
  window.localStorage.setItem(
    KEY,
    JSON.stringify(
      slugs.map((slug, index) => ({
        slug,
        title: slug,
        lastActivatedAt: 1_000 + index,
      })),
    ),
  );
}

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("useOpenDocTabs", () => {
  it("restores the previous session's tabs for the vault on its first render", () => {
    seed(["a", "b", "c"]);
    const { result } = renderHook(() =>
      useOpenDocTabs({ sourceKey: SOURCE, validSlugs: new Set(["a", "b", "c"]), stored: true }),
    );
    expect(result.current.tabs.map((tab) => tab.slug)).toEqual(["a", "b", "c"]);
    expect(result.current.hydrated).toBe(true);
    expect(result.current.restoredActiveSlug).toBe("c");
  });

  it("restores the separately remembered active slug before timestamp fallback", async () => {
    seed(["a", "b", "c"]);
    storeActiveDocSlug(SOURCE, "a");
    const { result } = renderHook(() =>
      useOpenDocTabs({ sourceKey: SOURCE, validSlugs: new Set(["a", "b", "c"]), stored: true }),
    );
    await act(async () => {});
    expect(result.current.restoredActiveSlug).toBe("a");
  });

  it("remembers an explicit active slug for the current vault", async () => {
    seed(["a", "b"]);
    const { result } = renderHook(() =>
      useOpenDocTabs({ sourceKey: SOURCE, validSlugs: new Set(["a", "b"]), stored: true }),
    );
    await act(async () => {});
    act(() => {
      result.current.rememberActiveSlug("b");
    });
    expect(readStoredActiveDocSlug(SOURCE)).toBe("b");
    expect(result.current.restoredActiveSlug).toBe("b");
  });

  it("keeps the stored tabs when a document opens right after mount", () => {
    // `openTab` merges into storage, never into state, so the previous session's tabs survive it.
    seed(["a", "b", "c"]);
    const { result } = renderHook(() =>
      useOpenDocTabs({
        sourceKey: SOURCE,
        validSlugs: new Set(["a", "b", "c", "d"]),
        stored: true,
      }),
    );

    act(() => {
      result.current.openTab("d", "D");
    });

    expect(readStoredDocTabs(SOURCE).map((tab) => tab.slug)).toEqual(["a", "b", "c", "d"]);
    expect(result.current.tabs.map((tab) => tab.slug)).toEqual(["a", "b", "c", "d"]);
  });

  it("does not leak the previous vault's tabs after a source switch", async () => {
    seed(["a", "b"]);
    window.localStorage.setItem(
      docTabsStorageKey("local:my-vault"),
      JSON.stringify([{ slug: "x", title: "X", lastActivatedAt: 1 }]),
    );
    const { result, rerender } = renderHook(
      ({ sourceKey }: { sourceKey: string }) =>
        useOpenDocTabs({ sourceKey, validSlugs: new Set(["a", "b", "x", "y"]), stored: true }),
      { initialProps: { sourceKey: SOURCE } },
    );
    await act(async () => {});
    expect(result.current.tabs.map((tab) => tab.slug)).toEqual(["a", "b"]);

    rerender({ sourceKey: "local:my-vault" });
    // A document opened before hydration after a vault switch must not leak the previous vault's tabs.
    act(() => {
      result.current.openTab("y", "Y");
    });
    expect(
      readStoredDocTabs("local:my-vault").map((tab) => tab.slug),
    ).toEqual(["x", "y"]);
    expect(readStoredDocTabs(SOURCE).map((tab) => tab.slug)).toEqual(["a", "b"]);
  });

  it("adds a new tab and persists it once hydrated", async () => {
    seed(["a"]);
    const { result } = renderHook(() =>
      useOpenDocTabs({ sourceKey: SOURCE, validSlugs: new Set(["a", "b"]), stored: true }),
    );
    await act(async () => {});
    act(() => {
      result.current.openTab("b", "B");
    });
    expect(result.current.tabs.map((tab) => tab.slug)).toEqual(["a", "b"]);
    expect(readStoredDocTabs(SOURCE).map((tab) => tab.slug)).toEqual(["a", "b"]);
  });

  it("closes the tab of a document gone from the folder, on screen and in storage, in the commit that learns it", () => {
    seed(["a", "gone", "c"]);
    const { result } = renderHook(() =>
      useOpenDocTabs({ sourceKey: SOURCE, validSlugs: new Set(["a", "c"]), stored: true }),
    );
    expect(result.current.tabs.map((tab) => tab.slug)).toEqual(["a", "c"]);
    expect(readStoredDocTabs(SOURCE).map((tab) => tab.slug)).toEqual(["a", "c"]);
  });

  it("hides out-of-scope tabs without pruning another reader's working set", async () => {
    seed(["ontology/a", "README"]);
    storeActiveDocSlug(SOURCE, "README");
    const { result } = renderHook(() =>
      useOpenDocTabs({
        sourceKey: SOURCE,
        validSlugs: new Set(["ontology/a", "README"]),
        visibleSlugs: new Set(["ontology/a"]),
        stored: true,
      }),
    );
    await act(async () => {});

    expect(result.current.tabs.map((tab) => tab.slug)).toEqual(["ontology/a"]);
    expect(result.current.restoredActiveSlug).toBe("ontology/a");
    expect(readStoredDocTabs(SOURCE).map((tab) => tab.slug)).toEqual(["ontology/a", "README"]);
  });

  it("shows no restored tabs when the active scope is empty", async () => {
    seed(["README"]);
    const { result } = renderHook(() =>
      useOpenDocTabs({
        sourceKey: SOURCE,
        validSlugs: new Set(["README"]),
        visibleSlugs: new Set(),
        stored: true,
      }),
    );
    await act(async () => {});

    expect(result.current.tabs).toEqual([]);
    expect(result.current.restoredActiveSlug).toBeNull();
    expect(readStoredDocTabs(SOURCE).map((tab) => tab.slug)).toEqual(["README"]);
  });

  it("keeps the example's tabs in the screen and writes none to storage", () => {
    seed(["a"]);
    const before = JSON.stringify(Object.entries(window.localStorage));
    const { result } = renderHook(() =>
      useOpenDocTabs({ sourceKey: SOURCE, validSlugs: new Set(["a", "b"]), stored: false }),
    );
    expect(result.current.tabs).toEqual([]);
    act(() => {
      result.current.openTab("b", "B");
      result.current.rememberActiveSlug("b");
    });
    expect(result.current.tabs.map((tab) => tab.slug)).toEqual(["b"]);
    expect(JSON.stringify(Object.entries(window.localStorage))).toBe(before);
  });
});
