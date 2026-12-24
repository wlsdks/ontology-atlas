import { act, fireEvent, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { useScreenEscape } from "@/shared/lib/overlays/escape-layers";

const report = {
  status: "ready", total: 3, filesCounted: 9, unreadable: 0, offMapTotal: 1, weeks: [], historyStart: null, head: "c",
  places: [
    { id: "concept:capabilities/faq", conceptId: "capabilities/faq", folder: "src/faq", count: 2, countEightWeeksAgo: null, rank: 1, shapes: [], files: [] },
    { id: "folder:src/legacy", conceptId: null, folder: "src/legacy", count: 1, countEightWeeksAgo: null, rank: 2, shapes: [], files: [] },
  ],
};
vi.mock("@/entities/workarounds", () => ({
  useWorkaroundsReport: () => ({ report, progress: null, failed: null, recount: vi.fn() }),
  useWorkaroundFixes: () => ({ fixes: [], reload: vi.fn() }),
}));
vi.mock("@/features/workarounds-fix", () => ({ useWorkaroundsFixLoop: () => ({ runs: [] }) }));
vi.mock("@tanstack/react-router", async (importOriginal) => ({ ...(await importOriginal<typeof import("@tanstack/react-router")>()), useNavigate: () => vi.fn() }));
vi.mock("../../lib/workarounds/lens-marks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/workarounds/lens-marks")>()),
  nodesByDocument: () => new Map([["capabilities/faq", { id: "capability:faq", name: "FAQ" }]]),
}));

import { useWorkaroundsLens } from "./use-workarounds-lens";

const showConcept = vi.fn();
const setRouteState = vi.fn();
const leavePath = vi.fn();
const closeConcept = vi.fn();
const nodes: readonly KnowledgeGraphNode[] = [];

const openLens = (pathShown: boolean) =>
  renderHook(
    (props: { pathShown: boolean; openConceptId?: string }) => {
      useScreenEscape(true, leavePath);
      return useWorkaroundsLens({
        routeLens: "workarounds", pathShown: props.pathShown, showConcept, openConceptId: props.openConceptId ?? null, closeConcept, setRouteState, vaultRoot: "/shop", nodes,
        agentLabel: null, sendToAgent: vi.fn(), openDock: vi.fn(), onFailed: vi.fn(),
        keysBlocked: { createNodeOpen: false, agentAwaitingDecision: false },
      });
    },
    { initialProps: { pathShown } as { pathShown: boolean; openConceptId?: string } },
  );

beforeEach(() => [showConcept, setRouteState, leavePath, closeConcept].forEach((spy) => spy.mockReset()));

describe("a chosen workaround beside a path view", () => {
  it.each([
    ["its row", (lens: ReturnType<typeof openLens>) => lens.result.current.lensProps!.onSelect("concept:capabilities/faq")],
    ["its rank key", () => void fireEvent.keyDown(document.body, { key: "1" })],
  ])("brings its concept back on the map when chosen by %s", (_how, choose) => {
    const lens = openLens(true);
    act(() => choose(lens));
    expect(lens.result.current.lensProps!.selectedPlaceId).toBe("concept:capabilities/faq");
    expect(showConcept).toHaveBeenCalledWith("capability:faq");
  });

  it("asks nothing of the map for a folder outside it", () => {
    const lens = openLens(true);
    act(() => lens.result.current.lensProps!.onSelect("folder:src/legacy"));
    expect(showConcept).not.toHaveBeenCalled();
  });

  it("lets the place go when a path opens over it, and Escape leaves the path before the lens", () => {
    const lens = openLens(false);
    act(() => lens.result.current.lensProps!.onSelect("concept:capabilities/faq"));
    lens.rerender({ pathShown: true });
    expect(lens.result.current.lensProps!.selectedPlaceId).toBeNull();

    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(leavePath).toHaveBeenCalledTimes(1);
    expect(setRouteState).not.toHaveBeenCalled();
    lens.rerender({ pathShown: false });
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(setRouteState).toHaveBeenCalledWith({ lens: null });
  });
});

describe("a workaround's details and a concept's card, which share one seat", () => {
  it("closes the open card for a place chosen after it, and lets the place go for a card opened after that", () => {
    const lens = openLens(false);
    lens.rerender({ pathShown: false, openConceptId: "capability:other" });
    act(() => lens.result.current.lensProps!.onSelect("folder:src/legacy"));
    expect(closeConcept).toHaveBeenCalledTimes(1);
    lens.rerender({ pathShown: false });
    expect(lens.result.current.lensProps!.selectedPlaceId).toBe("folder:src/legacy");

    lens.rerender({ pathShown: false, openConceptId: "capability:other" });
    expect(lens.result.current.lensProps!.selectedPlaceId).toBeNull();
  });
});
