import { act, render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { FixedLocalVault } from "@/tests/helpers/fixed-local-vault";
import { heldVaultThroughRust, type HeldVaultThroughRust } from "@/tests/helpers/held-vault-through-rust";
import { idsInside, useTopologyPathLens } from "./use-topology-path-lens";

const api = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  isTauri: () => true,
  invoke: api.invoke,
}));

const capability = (...needs: string[]) => `---\nkind: capability\ndepends_on: [${needs.join(", ")}]\n---\n`;
const FILES = { "capabilities/a.md": capability(), "capabilities/b.md": capability("a"), "capabilities/c.md": capability("b"), "capabilities/alone.md": capability() };
const NODES = ["a", "b", "c", "alone"].map((name) => ({ id: `capability:${name}`, title: name, kind: "capability", evidenceIds: [] })) as never[];
const NONE = new Set<string>();
const PROJECTS = new Map();
const t = (key: string, values?: Record<string, string | number>) => `${key}${values?.hops ?? ""}`;

let drawn: ReturnType<typeof useTopologyPathLens>[] = [];
function Reader({ from, to }: { from: string; to: string }) {
  drawn.push(useTopologyPathLens({
    sourceSlug: from, targetSlug: to, projectBySlug: PROJECTS, ontologyNodes: NODES, mapNodes: NODES, mapEdges: [], expandedParentSet: NONE, realmRootId: null, locale: "en", t,
  }));
  return null;
}
const page = (folder: HeldVaultThroughRust, from: string, to: string) => (
  <FixedLocalVault vault={folder.vault()}><Reader from={`capability:${from}`} to={`capability:${to}`} /></FixedLocalVault>
);
const last = () => drawn.at(-1)!;

it("expands the inside of one concept only", () => {
  const ids = ["project:shop", "domain:order", "capability:pay", "element:card", "domain:stock"];
  const holds = [["project:shop", "domain:order"], ["domain:order", "capability:pay"], ["capability:pay", "element:card"], ["project:shop", "domain:stock"]];
  const inside = idsInside(
    "domain:order",
    ids.map((id) => ({ id })) as never[],
    holds.map(([source, target]) => ({ id: `${source}-${target}`, kind: "contains", source, target })) as never[],
  );
  expect([...inside]).toEqual(["domain:order", "capability:pay", "element:card"]);
});

describe("the path lens", () => {
  let folder: HeldVaultThroughRust;
  beforeEach(async () => {
    drawn = [];
    folder = await heldVaultThroughRust(FILES);
    api.invoke.mockReset();
    api.invoke.mockImplementation((command: string, args: unknown) => folder.invoke(command, args));
  });

  it("claims no path and no length before the answer, and keeps the last way lit until the next", async () => {
    const { rerender } = render(page(folder, "a", "c"));
    expect(last()).toMatchObject({ pathChipOutcome: null, pathLensNodeIds: null, pathChipState: { kind: "unanswered" } });
    await waitFor(() => expect(last().pathChipOutcome).toBe("analysis.pathChipResolved2"));
    expect([...last().pathLensNodeIds!]).toEqual(["capability:a", "capability:b", "capability:c"]);
    expect([...last().pathLensEdgeIds!]).toEqual(["capability:b--depends_on-->capability:a", "capability:c--depends_on-->capability:b"]);

    rerender(page(folder, "a", "b"));
    expect(last().pathChipOutcome).toBeNull();
    expect(last().pathLensNodeIds!.size).toBe(3);
    await waitFor(() => expect(last().pathChipOutcome).toBe("analysis.pathChipResolved1"));
    expect(last().pathLensNodeIds!.size).toBe(2);
  });

  it("says no path only when Rust says so", async () => {
    const { rerender } = render(page(folder, "a", "alone"));
    await waitFor(() => expect(last().pathChipOutcome).toBe("analysis.pathChipNoPath"));
    api.invoke.mockReset();
    api.invoke.mockImplementation(() => Promise.reject("answer-failed"));
    rerender(page(folder, "b", "alone"));
    await waitFor(() => expect(api.invoke).toHaveBeenCalled());
    await act(() => Promise.allSettled(api.invoke.mock.results.map(({ value }) => value)));
    expect(last()).toMatchObject({ pathChipOutcome: null, pathChipState: { kind: "unanswered" } });
  });
});
