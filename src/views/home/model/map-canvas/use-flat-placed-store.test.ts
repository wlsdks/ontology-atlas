import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFlatPlaced, writeFlatPlaced } from "./flat-placed-store";
import { useFlatPlacedStore } from "./use-flat-placed-store";

const vault = vi.hoisted(() => ({ example: false }));
vi.mock("@/entities/vault-session", () => ({ useLocalVaultState: () => vault }));

describe("useFlatPlacedStore", () => {
  afterEach(() => {
    window.localStorage.clear();
    vault.example = false;
  });

  it("neither reads nor writes storage for the read-only example", () => {
    vault.example = true;
    const { result } = renderHook(() => useFlatPlacedStore("no-folder"));
    result.current.markPlaced();
    expect(result.current.placedBefore()).toBe(true);
    expect(readFlatPlaced("no-folder")).toBe(false);
    writeFlatPlaced("no-folder");
    expect(renderHook(() => useFlatPlacedStore("no-folder")).result.current.placedBefore()).toBe(false);
  });

  it("marks a folder for the next time it is opened", () => {
    const first = renderHook(() => useFlatPlacedStore("local:alpha")).result.current;
    expect(first.placedBefore()).toBe(false);
    first.markPlaced();
    expect(first.placedBefore()).toBe(true);
    expect(renderHook(() => useFlatPlacedStore("local:alpha")).result.current.placedBefore()).toBe(true);
  });

  it("re-reads when the folder changes", () => {
    writeFlatPlaced("local:beta");
    const { result, rerender } = renderHook(({ key }) => useFlatPlacedStore(key), { initialProps: { key: "local:alpha" } });
    expect(result.current.placedBefore()).toBe(false);
    rerender({ key: "local:beta" });
    expect(result.current.placedBefore()).toBe(true);
  });

  it("makes no function per folder, so a kept store cannot pin the render that made it", () => {
    const { result, rerender } = renderHook(({ key }) => useFlatPlacedStore(key), { initialProps: { key: "local:alpha" } });
    const first = result.current;
    rerender({ key: "local:beta" });
    const second = result.current;
    expect(second).not.toBe(first);
    for (const method of ["placedBefore", "markPlaced"] as const) expect(second[method]).toBe(first[method]);
    expect(Object.values(second).filter((value) => typeof value === "function")).toEqual([]);
  });
});
