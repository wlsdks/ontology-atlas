import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

const vault = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("@/entities/vault-session", () => ({ useLocalVaultState: () => vault.current }));
vi.mock("@/shared/lib/desktop-shell/desktop-shell", () => ({ isDesktopShell: () => true }));
vi.mock("@/shared/lib/desktop-shell/tauri-install-link", () => ({ installLinkAskedAtLaunch: async () => null }));
vi.mock("@/shared/lib/vault-folder/native-vault/tauri-vault-runtime", () => ({ getTauriVaultRootPath: () => "/work/new/atlas" }));
vi.mock("@/shared/lib/navigation/last-place-store", async (original) => ({
  ...(await original<typeof import("@/shared/lib/navigation/last-place-store")>()),
  placeToOpen: async () => null,
}));
vi.mock("@tanstack/react-router", () => ({ useRouter: () => ({ latestLocation: { pathname: "/en/topology/", search: {} }, navigate: async () => undefined }) }));

import { useLastPlaceArrival } from "./use-last-place-arrival";

const opening = { example: null, manifest: null, partialTotal: null, shownHandle: {}, status: "loading" };

it("lets the map draw once for a folder that opens, not before anything of it is read and again after", async () => {
  vault.current = opening;
  const seen: boolean[] = [];
  const page = renderHook(() => {
    const settled = useLastPlaceArrival();
    if (seen.at(-1) !== settled) seen.push(settled);
  });
  vault.current = { ...opening, manifest: { docs: [] }, status: "loaded" };
  await act(async () => page.rerender());
  expect(seen).toEqual([false, true]);
});

it("still draws the map for a folder that could not be read, which is where the failure is said", () => {
  vault.current = { ...opening, status: "error" };
  expect(renderHook(() => useLastPlaceArrival()).result.current).toBe(true);
});
