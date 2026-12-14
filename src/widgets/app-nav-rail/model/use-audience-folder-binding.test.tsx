import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { bindAudienceFolder, readAudiencePlain, writeAudiencePlain } from "@/shared/lib/preferences/audience-preference";
import { useAudienceFolderBinding } from "./use-audience-folder-binding";

const mocks = vi.hoisted(() => ({ handle: null as { root: string } | null, example: false }));

vi.mock("@/entities/vault-session", () => ({ useLocalVaultState: () => ({ handle: mocks.handle, example: mocks.example }) }));
vi.mock("@/shared/lib/vault-folder/native-vault/tauri-vault-runtime", () => ({
  getTauriVaultRootPath: (handle: { root: string }) => handle.root,
}));

describe("useAudienceFolderBinding", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    mocks.example = false;
    bindAudienceFolder(null);
  });

  it("reads and writes the view mode of whichever folder is open", () => {
    mocks.handle = { root: "/Users/me/shop" };
    const { rerender } = renderHook(() => useAudienceFolderBinding());
    writeAudiencePlain(true);
    mocks.handle = { root: "/Users/me/engine" };
    rerender();
    expect(readAudiencePlain()).toBe(false);
    mocks.handle = { root: "/Users/me/shop" };
    rerender();
    expect(readAudiencePlain()).toBe(true);
  });

  it("goes back to the unkeyed value when no folder is open", () => {
    writeAudiencePlain(true);
    mocks.handle = { root: "/Users/me/shop" };
    const { rerender } = renderHook(() => useAudienceFolderBinding());
    writeAudiencePlain(false);
    mocks.handle = null;
    rerender();
    expect(readAudiencePlain()).toBe(true);
  });

  it("opens the example in General and keeps its value in memory, leaving every stored value as it was", () => {
    writeAudiencePlain(false);
    mocks.handle = { root: "/Users/me/shop" };
    const { rerender } = renderHook(() => useAudienceFolderBinding());
    writeAudiencePlain(false);
    const stored = JSON.stringify(window.localStorage);

    mocks.handle = null;
    mocks.example = true;
    rerender();
    expect(readAudiencePlain()).toBe(true);
    writeAudiencePlain(false);
    expect(readAudiencePlain()).toBe(false);
    expect(JSON.stringify(window.localStorage)).toBe(stored);

    mocks.example = false;
    mocks.handle = { root: "/Users/me/shop" };
    rerender();
    expect(readAudiencePlain()).toBe(false);
    mocks.handle = null;
    mocks.example = true;
    rerender();
    expect(readAudiencePlain()).toBe(true);
  });
});
