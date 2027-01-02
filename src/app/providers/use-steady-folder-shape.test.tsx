import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { destinationsForVaultShape, railDestinationsForVaultShape } from "@/shared/config/destinations";
import type { FolderShape } from "@/shared/lib/open-vault/open-vault-protocol";

import { useSteadyFolderShape } from "./use-steady-folder-shape";

const EMPTY: FolderShape = { map: false, wiki: false, organization: false, organizationDocuments: false, sources: false };
const SOURCES = { ...EMPTY, sources: true };
const WIKI = { ...SOURCES, wiki: true };

function open(folder: string | null, shape: FolderShape | null, isRead = true) {
  const { result, rerender } = renderHook(
    (props: { folder: string | null; shape: FolderShape | null; isRead: boolean }) => useSteadyFolderShape(props.folder, props.shape, props.isRead),
    { initialProps: { folder, shape, isRead } },
  );
  return { result, then: (next: FolderShape | null, at = folder, read = true) => rerender({ folder: at, shape: next, isRead: read }) };
}

describe("useSteadyFolderShape", () => {
  it("keeps the rail of a folder opened empty while documents and pages arrive", () => {
    const { result, then } = open("/a", EMPTY);
    then(SOURCES);
    expect(result.current).toEqual(EMPTY);
    then(WIKI);
    expect(result.current).toEqual(EMPTY);
  });

  it("follows a map or an organization at once", () => {
    const { result, then } = open("/a", EMPTY);
    then({ ...WIKI, map: true });
    expect(result.current?.map).toBe(true);
    then({ ...EMPTY, organization: true });
    expect(result.current?.organization).toBe(true);
  });

  it("draws an organization folder's other tiles as soon as its first typed document arrives", () => {
    const { result, then } = open("/a", { ...EMPTY, organization: true });
    expect([...railDestinationsForVaultShape(result.current)]).toEqual(["teach", "organization", "agents", "atlasHand", "thisComputer", "git"]);
    then({ ...EMPTY, organization: true, organizationDocuments: true });
    // Automations keeps its key alone there.
    expect([...railDestinationsForVaultShape(result.current)]).toEqual([...destinationsForVaultShape(result.current)].filter((id) => id !== "automations"));
    expect(railDestinationsForVaultShape(result.current).has("today")).toBe(true);
  });

  it("gives a folder of documents its own shape on opening, also after another folder", () => {
    const { result, then } = open("/a", EMPTY);
    then(SOURCES, "/b");
    expect(result.current).toEqual(SOURCES);
    then(WIKI, "/b");
    expect(result.current).toEqual(WIKI);
  });

  it("does not take a folder still being read for an empty one", () => {
    const { result, then } = open("/a", EMPTY, false);
    then(SOURCES);
    expect(result.current).toEqual(SOURCES);
  });
});
