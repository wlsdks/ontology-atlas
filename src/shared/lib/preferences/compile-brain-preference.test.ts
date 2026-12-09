import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  chooseCompileBrain,
  clearStoredCompileBrain,
  COMPILE_BRAIN_STORAGE_KEY,
  DEFAULT_COMPILE_BRAIN,
  forgetCompileBrain,
  readCompileBrain,
  readStoredCompileBrain,
  useCompileBrain,
  useCompileBrainChoice,
  writeStoredCompileBrain,
} from "./compile-brain-preference";

function storage(initial?: string): Storage {
  const map = new Map<string, string>();
  if (initial !== undefined) map.set(COMPILE_BRAIN_STORAGE_KEY, initial);
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => [...map.keys()][index] ?? null,
    removeItem: (key: string) => void map.delete(key),
    setItem: (key: string, value: string) => void map.set(key, value),
  } as Storage;
}

describe("the stored compile brain", () => {
  it("round-trips both brains", () => {
    const store = storage();
    writeStoredCompileBrain(store, "local");
    expect(readStoredCompileBrain(store)).toBe("local");
    writeStoredCompileBrain(store, "agent");
    expect(readStoredCompileBrain(store)).toBe("agent");
    clearStoredCompileBrain(store);
    expect(readStoredCompileBrain(store)).toBeNull();
  });

  it("reads anything else as no choice at all", () => {
    // A hand-edited or older value must not resolve to a brain by accident.
    expect(readStoredCompileBrain(storage("claude"))).toBeNull();
    expect(readStoredCompileBrain(storage(""))).toBeNull();
  });

  it("survives storage that refuses to answer", () => {
    const blocked = {
      getItem: () => {
        throw new Error("site data blocked");
      },
      setItem: () => {
        throw new Error("site data blocked");
      },
      removeItem: () => {
        throw new Error("site data blocked");
      },
    } as unknown as Storage;
    expect(readStoredCompileBrain(blocked)).toBeNull();
    expect(() => writeStoredCompileBrain(blocked, "local")).not.toThrow();
    expect(() => clearStoredCompileBrain(blocked)).not.toThrow();
  });
});

describe("the compile brain as a preference", () => {
  afterEach(() => window.localStorage.clear());

  it("starts on the coding agent with nothing stored", () => {
    expect(readCompileBrain()).toBe("agent");
    expect(renderHook(useCompileBrain).result.current).toBe("agent");
  });

  it("tells the Wiki's picker at once when the settings sheet chooses, and back", () => {
    const wiki = renderHook(useCompileBrainChoice);
    const sheet = renderHook(useCompileBrain);
    act(() => chooseCompileBrain("local"));
    expect(window.localStorage.getItem(COMPILE_BRAIN_STORAGE_KEY)).toBe("local");
    expect(wiki.result.current.stored).toBe("local");
    expect(sheet.result.current).toBe("local");

    act(() => wiki.result.current.choose("agent"));
    expect(sheet.result.current).toBe("agent");

    act(() => forgetCompileBrain());
    expect(window.localStorage.getItem(COMPILE_BRAIN_STORAGE_KEY)).toBeNull();
    expect(wiki.result.current.stored).toBeNull();
    expect(sheet.result.current).toBe(DEFAULT_COMPILE_BRAIN);
  });
});
