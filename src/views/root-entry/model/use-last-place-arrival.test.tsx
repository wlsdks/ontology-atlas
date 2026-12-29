import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const page = vi.hoisted(() => ({ own: "/en/", address: "/en/", search: {} as Record<string, string> }));
const screens = vi.hoisted(() => ({ left: null as string | null }));
vi.mock("@/shared/lib/preferences/last-screen", () => ({ takeScreenLeft: () => screens.left }));
vi.mock("@/entities/vault-session", () => ({ useLocalVaultState: () => ({ example: false, manifest: { docs: [] }, partialTotal: 0, shownHandle: {} }) }));
vi.mock("@/shared/lib/desktop-shell/desktop-shell", () => ({ isDesktopShell: () => true }));
vi.mock("@/shared/lib/navigation/tauri-install-link", () => ({ installLinkAskedAtLaunch: async () => null }));
vi.mock("@/shared/lib/vault-folder/native-vault/tauri-vault-runtime", () => ({ getTauriVaultRootPath: () => "/work/new/atlas" }));
vi.mock("@/shared/lib/navigation/last-place-store", () => ({
  addressIsOtherFolders: () => false,
  arriveAtLastPlace: () => undefined,
  lastPlaceStands: () => false,
  placeToOpen: async () => null,
}));
vi.mock("@tanstack/react-router", () => ({
  useMatch: ({ select }: { select: (match: { pathname: string }) => unknown }) => select({ pathname: page.own }),
  useRouterState: ({ select }: { select: (state: { location: { pathname: string } }) => unknown }) => select({ location: { pathname: page.address } }),
  useRouter: () => ROUTER,
}));
const ROUTER = { get latestLocation() { return { pathname: page.address, search: page.search }; }, navigate: async (_address: object) => undefined };

import { useLastPlaceArrival } from "./use-last-place-arrival";

beforeEach(() => {
  Object.assign(page, { own: "/en/", address: "/en/", search: {} });
  screens.left = null;
});

async function shown() {
  const hook = renderHook(() => useLastPlaceArrival());
  await act(async () => undefined);
  return hook;
}

it("lets the page at its own address draw the map once the folder's place is known", async () => {
  expect((await shown()).result.current).toBe(true);
});

it("draws no map on a page already being left, which would take the next map's request with it", async () => {
  page.address = "/en/topology/";
  const hook = await shown();
  expect(hook.result.current).toBe(false);

  page.address = "/en/";
  await act(async () => hook.rerender());
  expect(hook.result.current).toBe(true);
});

it("keeps the map a page had drawn while the next page is on its way", async () => {
  const hook = await shown();
  page.address = "/en/topology/";
  await act(async () => hook.rerender());
  expect(hook.result.current).toBe(true);
});

it("opens on the screen this folder was left on, once, and never over what a link asked for", async () => {
  const navigate = vi.spyOn(ROUTER, "navigate");
  screens.left = "workStatus";
  const hook = await shown();
  expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ to: "/$locale/work-status/", replace: true }));
  expect(hook.result.current, "no map is drawn on the way").toBe(false);

  navigate.mockClear();
  for (const left of ["map", "a-screen-that-left"]) {
    screens.left = left;
    expect((await shown()).result.current).toBe(true);
  }
  screens.left = "workStatus";
  page.search = { p: "domains/order" };
  await shown();
  expect(navigate).not.toHaveBeenCalled();
});
