import { act, fireEvent, renderHook } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { useScreenEscape } from "@/shared/lib/overlays/escape-layers";
import type { PlaceId } from "@/shared/lib/workarounds";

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

import {
  applyHomeRouteState,
  DEFAULT_HOME_ROUTE_STATE,
  leavePathRouteState,
  parseHomeRouteState,
  selectTopologyNodeRouteState,
  selectTopologyPathRouteState,
  showConceptRouteState,
  type HomeRouteState,
} from "../route-state/url-state";
import { useWorkaroundsLens } from "./use-workarounds-lens";

const leavePath = vi.fn();
const leaveConcept = vi.fn();
const nodes: readonly KnowledgeGraphNode[] = [];

/** The lens over the map's route state, which goes through the address on every write as the router's does. */
function useLensOnAddress(start: Partial<HomeRouteState>) {
  const [state, setState] = useState<HomeRouteState>({ ...DEFAULT_HOME_ROUTE_STATE, lens: "workarounds", ...start });
  useScreenEscape(true, () => {
    leavePath();
    setState(leavePathRouteState);
  });
  const lens = useWorkaroundsLens({
    routeLens: state.lens, routePlaceId: state.lensPlaceId, pathShown: state.analysisMode === "path", openConceptId: state.selectedSlug, leaveConcept,
    showingConcept: (current, conceptId) => showConceptRouteState(current, conceptId, null, new Map()),
    setRouteState: (updater) => setState((current) => parseHomeRouteState(applyHomeRouteState({}, typeof updater === "function" ? updater(current) : { ...current, ...updater }))),
    vaultRoot: "/shop", nodes, agentLabel: null, sendToAgent: vi.fn(), onFailed: vi.fn(),
    keysBlocked: { createNodeOpen: false, agentAwaitingDecision: false },
  });
  return { lens, state, setState };
}
const openLens = (start: Partial<HomeRouteState> = {}) => renderHook(() => useLensOnAddress(start));
type Opened = ReturnType<typeof openLens>;
const choose = (opened: Opened, placeId: PlaceId) => act(() => opened.result.current.lens.lensProps!.onSelect(placeId));
const chosen = (opened: Opened) => opened.result.current.lens.lensProps?.selectedPlaceId;
const PATH = { analysisMode: "path", pathSourceSlug: "domain:orders", pathTargetSlug: "domain:payments" } as const;

beforeEach(() => [leavePath, leaveConcept].forEach((spy) => spy.mockReset()));

describe("a chosen workaround beside a path view", () => {
  it.each([
    ["its row", (opened: Opened) => choose(opened, "concept:capabilities/faq")],
    ["its rank key", () => void fireEvent.keyDown(document.body, { key: "1" })],
  ])("brings its concept back on the map when chosen by %s", (_how, press) => {
    const opened = openLens(PATH);
    press(opened);
    expect(chosen(opened)).toBe("concept:capabilities/faq");
    expect(opened.result.current.state.analysisMode).toBe("overview");
  });

  it("asks nothing of the map for a folder outside it", () => {
    const opened = openLens(PATH);
    choose(opened, "folder:src/legacy");
    expect(chosen(opened)).toBe("folder:src/legacy");
    expect(opened.result.current.state).toMatchObject(PATH);
  });

  it("lets the place go when a path opens over it, and Escape leaves the path before the lens", () => {
    const opened = openLens();
    choose(opened, "concept:capabilities/faq");
    act(() => opened.result.current.setState((current) => selectTopologyPathRouteState(current, { sourceSlug: PATH.pathSourceSlug, targetSlug: PATH.pathTargetSlug })));
    expect(chosen(opened)).toBeNull();

    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(leavePath).toHaveBeenCalledTimes(1);
    expect(opened.result.current.state.lens).toBe("workarounds");
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(opened.result.current.state.lens).toBeNull();
  });
});

describe("a workaround's details and a concept's card, which share one seat", () => {
  it("closes the open card for a place chosen after it, and lets the place go for a card opened after that", () => {
    const opened = openLens({ selectedSlug: "capability:other" });
    choose(opened, "folder:src/legacy");
    expect(leaveConcept).toHaveBeenCalledTimes(1);
    expect(opened.result.current.state.selectedSlug).toBeNull();
    expect(chosen(opened)).toBe("folder:src/legacy");

    act(() => opened.result.current.setState((current) => selectTopologyNodeRouteState(current, "capability:other")));
    expect(opened.result.current.lens.lensSelectedId).toBeNull();
  });
});

describe("the chosen place, which the address holds", () => {
  it("is chosen again on a map that opens at its address", () => {
    const opened = openLens({ lensPlaceId: "concept:capabilities/faq" });
    expect(chosen(opened)).toBe("concept:capabilities/faq");
    expect(opened.result.current.lens.lensSelectedId).toBe("capability:faq");
  });

  it("holds neither the seat nor an Escape once nothing is counted there", () => {
    const opened = openLens({ lensPlaceId: "concept:capabilities/merged-away" });
    expect(chosen(opened)).toBeNull();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(opened.result.current.state.lens).toBeNull();
  });
});
