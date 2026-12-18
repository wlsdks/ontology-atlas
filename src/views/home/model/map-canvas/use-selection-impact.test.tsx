import { render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { FixedLocalVault } from "@/tests/helpers/fixed-local-vault";
import { heldVaultThroughRust, type HeldVaultThroughRust } from "@/tests/helpers/held-vault-through-rust";
import type { NeuralImpact } from "@/widgets/ontology-map";
import { useSelectionImpact } from "./use-selection-impact";

const api = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  isTauri: () => true,
  invoke: api.invoke,
}));

const capability = (...needs: string[]) => `---\nkind: capability\ndepends_on: [${needs.join(", ")}]\n---\n`;
const FILES = { "capabilities/a.md": capability(), "capabilities/b.md": capability("a"), "capabilities/c.md": capability("b") };

let drawn: { asked: string | null; impact: NeuralImpact | null }[] = [];
function Reader({ selected }: { selected: string | null }) {
  drawn.push({ asked: selected, impact: useSelectionImpact(selected) });
  return null;
}
const page = (folder: HeldVaultThroughRust, selected: string | null) => (
  <FixedLocalVault vault={folder.vault()}><Reader selected={selected} /></FixedLocalVault>
);
const reached = () => {
  const impact = drawn.at(-1)!.impact;
  return impact && Object.fromEntries(impact.distance);
};

describe("what the map spreads a selection through", () => {
  let folder: HeldVaultThroughRust;
  beforeEach(async () => {
    drawn = [];
    folder = await heldVaultThroughRust(FILES);
    api.invoke.mockReset();
    api.invoke.mockImplementation((command: string, args: unknown) => folder.invoke(command, args));
  });

  it("is unknown until the answer for this selection, and never another selection's", async () => {
    const { rerender } = render(page(folder, "capability:a"));
    expect(drawn.at(-1)!.impact).toBeNull();
    await waitFor(() => expect(reached()).toEqual({ "capability:b": 1, "capability:c": 2 }));
    rerender(page(folder, "capability:b"));
    expect(drawn.at(-1)!.impact).toBeNull();
    await waitFor(() => expect(reached()).toEqual({ "capability:c": 1 }));
    expect(drawn.every(({ asked, impact }) => impact === null || impact.focusId === asked)).toBe(true);
    rerender(page(folder, null));
    expect(drawn.at(-1)!.impact).toBeNull();
  });

  it("stays through a save until the new answer about the same concept", async () => {
    const { rerender } = render(page(folder, "capability:a"));
    await waitFor(() => expect(reached()).not.toBeNull());
    const from = drawn.length;
    await folder.save({ "capabilities/d.md": capability("c") });
    rerender(page(folder, "capability:a"));
    await waitFor(() => expect(reached()).toMatchObject({ "capability:d": 3 }));
    expect(drawn.slice(from).every(({ impact }) => impact !== null)).toBe(true);
  });

  it("reaches nothing for a concept the folder has not, and when Rust cannot answer", async () => {
    const { rerender } = render(page(folder, "synth-cap-0"));
    await waitFor(() => expect(reached()).toEqual({}));
    api.invoke.mockImplementation(() => Promise.reject("answer-failed"));
    rerender(page(folder, "capability:a"));
    await waitFor(() => expect(reached()).toEqual({}));
  });
});
