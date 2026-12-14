import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { bindAudienceFolder, readAudiencePlain, writeAudiencePlain } from "@/shared/lib/preferences/audience-preference";
import { useAudienceFolderBinding } from "./use-audience-folder-binding";

const mocks = vi.hoisted(() => ({ handle: null as { root: string } | null }));

vi.mock("@/entities/vault-session", () => ({ useLocalVaultState: () => ({ handle: mocks.handle }) }));
vi.mock("@/shared/lib/vault-folder/native-vault/tauri-vault-runtime", () => ({
  getTauriVaultRootPath: (handle: { root: string }) => handle.root,
}));

describe("useAudienceFolderBinding", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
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
});
