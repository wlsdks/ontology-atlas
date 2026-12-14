import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DialMemory } from "@/widgets/ontology-map";
import { readFlatRingMemory, writeFlatRingMemory } from "./flat-ring-memory-store";
import { useFlatRingMemory } from "./use-flat-ring-memory";

const vault = vi.hoisted(() => ({ example: false }));
vi.mock("@/entities/vault-session", () => ({ useLocalVaultState: () => vault }));

const memory = (angle: number): DialMemory => ({
  order: ["domain:a"],
  radiusByStep: new Map([[0, 400]]),
  angleById: new Map([["domain:a", { step: 0, angle }]]),
  itemOrder: new Map([["domain:a", ["capability:x"]]]),
});

describe("useFlatRingMemory", () => {
  afterEach(() => {
    window.localStorage.clear();
    vault.example = false;
  });

  it("keeps the read-only example's arrangement in memory, never in storage", () => {
    writeFlatRingMemory("no-folder", memory(3));
    vault.example = true;
    const { result } = renderHook(() => useFlatRingMemory("no-folder"));
    expect(result.current.current()).toBeNull();
    const next = memory(4);
    result.current.write(next);
    expect(result.current.current()).toBe(next);
    expect(readFlatRingMemory("no-folder")?.angleById.get("domain:a")).toEqual({ step: 0, angle: 3 });
  });

  it("reads the folder's record once and returns the latest write", () => {
    writeFlatRingMemory("local:alpha", memory(1));
    const { result } = renderHook(() => useFlatRingMemory("local:alpha"));
    expect(result.current.current()?.angleById.get("domain:a")).toEqual({ step: 0, angle: 1 });
    const next = memory(2);
    result.current.write(next);
    expect(result.current.current()).toBe(next);
  });

  it("re-reads when the folder changes", () => {
    writeFlatRingMemory("local:beta", memory(7));
    const { result, rerender } = renderHook(({ key }) => useFlatRingMemory(key), { initialProps: { key: "local:alpha" } });
    expect(result.current.current()).toBeNull();
    rerender({ key: "local:beta" });
    expect(result.current.current()?.angleById.get("domain:a")).toEqual({ step: 0, angle: 7 });
  });

  it("makes no function per folder, so a kept store cannot pin the render that made it", () => {
    const { result, rerender } = renderHook(({ key }) => useFlatRingMemory(key), { initialProps: { key: "local:alpha" } });
    const first = result.current;
    rerender({ key: "local:beta" });
    const second = result.current;
    expect(second).not.toBe(first);
    for (const method of ["current", "write"] as const) expect(second[method]).toBe(first[method]);
    expect(Object.values(second).filter((value) => typeof value === "function")).toEqual([]);
  });
});
