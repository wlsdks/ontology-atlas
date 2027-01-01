import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  cancel: vi.fn(),
  pathname: "/en/topology/",
  state: { __TSR_key: "first" },
  vault: { status: "loaded", manifest: null } as { status: string; manifest: object | null; handle?: { name: string } },
  arriving: null as object | null,
}));

vi.mock("@/entities/vault-session", () => ({
  useLocalVault: () => mocks.vault,
  useLocalVaultState: () => mocks.vault,
  useLocalVaultActions: () => mocks.vault,
  useArrivingManifest: () => mocks.arriving,
}));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const { navigateRecorder } = await import("@/tests/helpers/navigate-recorder");
  return { ...(await importOriginal<typeof import("@tanstack/react-router")>()), useLocation: ({ select }: { select: (at: { pathname: string; state: { __TSR_key: string } }) => unknown }) => select(mocks), useNavigate: () => navigateRecorder({ replace: mocks.replace }) };
});
vi.mock("@/shared/lib/navigation/map-navigation-pending", () => ({ cancelMapNavigation: mocks.cancel }));

import { countedFolder } from "@/tests/helpers/ontology-through-rust";

import { rememberEnteredFolder } from "@/shared/lib/navigation/entered-folder";
import { clearArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory-store";

import { useMapWaitsForFolder } from "./use-map-waits-for-folder";

const wikiPage = { slug: "wiki/plan", frontmatter: { title: "Plan" } };
const concept = { slug: "domains/reading", frontmatter: { kind: "domain" } };
const role = { slug: "organization/roles/claims-lead", frontmatter: { type: "role" } };

const NOTHING = await countedFolder();
const PAGE = await countedFolder(wikiPage);
const ORGANIZATION = await countedFolder(role, wikiPage);
const ORGANIZATION_TEMPLATE_ONLY = await countedFolder({ slug: "organization/_template", frontmatter: { title: "Shape" } });
const MAP_AND_ROLE = await countedFolder(role, concept);
const MAP_AND_PAGE = await countedFolder(wikiPage, concept);

describe("useMapWaitsForFolder", () => {
  beforeEach(() => {
    mocks.replace.mockClear();
    mocks.cancel.mockClear();
    mocks.arriving = null;
    mocks.pathname = "/en/topology/";
    mocks.state = { __TSR_key: "first" };
    clearArrivalMemory();
  });

  it("keeps a person on the map who goes there from a screen of a folder of pages", () => {
    rememberEnteredFolder("notes");
    mocks.vault = { status: "loaded", manifest: PAGE, handle: { name: "notes" } };
    const { result } = renderHook(() => useMapWaitsForFolder(null));
    expect(result.current).toBe(false);
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("keeps the map for a person who presses Map again before the other screen is drawn", () => {
    mocks.vault = { status: "loaded", manifest: PAGE, handle: { name: "notes" } };
    const { result, rerender } = renderHook(() => useMapWaitsForFolder(null));
    expect(mocks.replace).toHaveBeenCalledWith("/library/");
    mocks.state = { __TSR_key: "pressed" };
    rerender();
    expect(result.current).toBe(false);
  });

  it.each([
    ["another folder of pages opens while its map is on show", "/en/topology/", "other"],
    ["the app opens at its root", "/en/", "notes"],
  ])("still leads to the Library when %s", (_condition, pathname, opened) => {
    rememberEnteredFolder("notes");
    mocks.pathname = pathname;
    mocks.vault = { status: "loaded", manifest: PAGE, handle: { name: "notes" } };
    const { rerender } = renderHook(() => useMapWaitsForFolder(null));
    mocks.vault = { status: "loaded", manifest: PAGE, handle: { name: opened } };
    rerender();
    expect(mocks.replace).toHaveBeenCalledWith("/library/");
  });

  it("sends a loaded folder of pages with no map to the Library and drops the map's pending entry", () => {
    mocks.vault = { status: "loaded", manifest: PAGE };
    const { result } = renderHook(() => useMapWaitsForFolder(7));
    expect(result.current).toBe(true);
    expect(mocks.replace).toHaveBeenCalledWith("/library/");
    expect(mocks.cancel).toHaveBeenCalledWith(7);
  });

  it("sends a loaded organization folder with a document to Today, even with a wiki beside it", () => {
    mocks.vault = { status: "loaded", manifest: ORGANIZATION };
    const { result } = renderHook(() => useMapWaitsForFolder(3));
    expect(result.current).toBe(true);
    expect(mocks.replace).toHaveBeenCalledWith("/today/");
    expect(mocks.cancel).toHaveBeenCalledWith(3);
  });

  it("sends a loaded organization folder with only its template to Teach the AI", () => {
    mocks.vault = { status: "loaded", manifest: ORGANIZATION_TEMPLATE_ONLY };
    const { result } = renderHook(() => useMapWaitsForFolder(null));
    expect(result.current).toBe(true);
    expect(mocks.replace).toHaveBeenCalledWith("/teach/");
  });

  it("keeps the map for a codebase folder that also holds an organization document", () => {
    mocks.vault = { status: "loaded", manifest: MAP_AND_ROLE };
    const { result } = renderHook(() => useMapWaitsForFolder(null));
    expect(result.current).toBe(false);
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it.each([
    ["no part has brought anything yet", NOTHING],
    ["only wiki pages have arrived", PAGE],
  ])("waits without leaving while a folder arrives and %s", (_condition, arriving) => {
    mocks.vault = { status: "loading", manifest: null };
    mocks.arriving = arriving;
    const { result } = renderHook(() => useMapWaitsForFolder(null));
    expect(result.current).toBe(true);
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("draws the map as soon as an arriving part brings a concept", () => {
    mocks.vault = { status: "loading", manifest: null };
    mocks.arriving = MAP_AND_PAGE;
    const { result } = renderHook(() => useMapWaitsForFolder(null));
    expect(result.current).toBe(false);
  });

  it.each([
    ["holds a map beside its wiki", { status: "loaded", manifest: MAP_AND_PAGE }],
    ["is still loading", { status: "loading", manifest: PAGE }],
    ["is empty", { status: "loaded", manifest: NOTHING }],
  ])("keeps the map when the folder %s", (_condition, vault) => {
    mocks.vault = vault;
    const { result } = renderHook(() => useMapWaitsForFolder(null));
    expect(result.current).toBe(false);
    expect(mocks.replace).not.toHaveBeenCalled();
  });
});
