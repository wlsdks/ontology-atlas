import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  replace: vi.fn(),
  cancel: vi.fn(),
  vault: { status: "loaded", manifest: null } as { status: string; manifest: { docs: unknown[] } | null },
  arriving: null as { docs: unknown[] } | null,
}));

vi.mock("@/entities/vault-session", () => ({
  useLocalVault: () => mocks.vault,
  useLocalVaultState: () => mocks.vault,
  useLocalVaultActions: () => mocks.vault,
  useArrivingManifest: () => mocks.arriving,
}));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const { navigateRecorder } = await import("@/tests/helpers/navigate-recorder");
  return { ...(await importOriginal<typeof import("@tanstack/react-router")>()), useNavigate: () => navigateRecorder({ replace: mocks.replace }) };
});
vi.mock("@/shared/lib/navigation/map-navigation-pending", () => ({ cancelMapNavigation: mocks.cancel }));

import { useMapWaitsForFolder } from "./use-map-waits-for-folder";

const wikiPage = { slug: "wiki/plan", frontmatter: { title: "Plan" } };
const concept = { slug: "domains/reading", frontmatter: { kind: "domain" } };

describe("useMapWaitsForFolder", () => {
  beforeEach(() => {
    mocks.replace.mockClear();
    mocks.cancel.mockClear();
    mocks.arriving = null;
  });

  it("sends a loaded folder of pages with no map to the Library and drops the map's pending entry", () => {
    mocks.vault = { status: "loaded", manifest: { docs: [wikiPage] } };
    const { result } = renderHook(() => useMapWaitsForFolder(7));
    expect(result.current).toBe(true);
    expect(mocks.replace).toHaveBeenCalledWith("/library/");
    expect(mocks.cancel).toHaveBeenCalledWith(7);
  });

  it("sends a loaded organization folder with a document to its Map, even with a wiki beside it", () => {
    const role = { slug: "organization/roles/claims-lead", frontmatter: { type: "role" } };
    mocks.vault = { status: "loaded", manifest: { docs: [role, wikiPage] } };
    const { result } = renderHook(() => useMapWaitsForFolder(3));
    expect(result.current).toBe(true);
    expect(mocks.replace).toHaveBeenCalledWith("/organization-map/");
    expect(mocks.cancel).toHaveBeenCalledWith(3);
  });

  it("keeps the map for a codebase folder that also holds an organization document", () => {
    const role = { slug: "organization/roles/claims-lead", frontmatter: { type: "role" } };
    mocks.vault = { status: "loaded", manifest: { docs: [role, concept] } };
    const { result } = renderHook(() => useMapWaitsForFolder(null));
    expect(result.current).toBe(false);
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it.each([
    ["no part has brought anything yet", { docs: [] }],
    ["only wiki pages have arrived", { docs: [wikiPage] }],
  ])("waits without leaving while a folder arrives and %s", (_condition, arriving) => {
    mocks.vault = { status: "loading", manifest: null };
    mocks.arriving = arriving;
    const { result } = renderHook(() => useMapWaitsForFolder(null));
    expect(result.current).toBe(true);
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("draws the map as soon as an arriving part brings a concept", () => {
    mocks.vault = { status: "loading", manifest: null };
    mocks.arriving = { docs: [wikiPage, concept] };
    const { result } = renderHook(() => useMapWaitsForFolder(null));
    expect(result.current).toBe(false);
  });

  it.each([
    ["holds a map beside its wiki", { status: "loaded", manifest: { docs: [wikiPage, concept] } }],
    ["is still loading", { status: "loading", manifest: { docs: [wikiPage] } }],
    ["is empty", { status: "loaded", manifest: { docs: [] } }],
  ])("keeps the map when the folder %s", (_condition, vault) => {
    mocks.vault = vault;
    const { result } = renderHook(() => useMapWaitsForFolder(null));
    expect(result.current).toBe(false);
    expect(mocks.replace).not.toHaveBeenCalled();
  });
});
