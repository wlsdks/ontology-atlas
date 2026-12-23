import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { writeMapView } from "@/shared/lib/preferences/map-view-preferences";
import { useTopologyIndexPresentation } from "./use-topology-index-presentation";

type Options = Parameters<typeof useTopologyIndexPresentation>[0];
const nothing = () => {};

/** The page round the list: `window` is the window's width, `selected` a concept whose panel is open. */
function optionsOf({ folder = "/work/a", selected = false, creating = false, asksFlows = false }: { folder?: string; selected?: boolean; creating?: boolean; asksFlows?: boolean }): Options {
  return {
    datasheetModel: selected ? { slug: "domain:orders" } : null, analysisMode: "overview", setRouteState: nothing,
    routeState: { askIntent: null, askBusinessFlow: asksFlows }, meaningEditorIntent: false, indexState: null,
    topologyAuthoring: { canCreateNode: true, createNodeOpen: creating, selectedEdge: null },
    homeWorkbenchController: { acpDockFrameOpen: false, vaultAgentOpen: false },
    topologyVaultReadModel: { ontologyInsight: { nodes: [{}] }, placeRoot: folder },
    topologyRouteControls: { setIndexPreference: nothing, setIndexManualExpandWhileEmpty: nothing, baseRenderedIndexState: "expanded", indexManualExpandWhileEmpty: false },
    topologyCanvasFocus: { nodePopoverDismissed: false, nodePopoverPositionerRef: { current: null }, lastCanvasPointerRef: { current: null } },
    codeReaderRoom: { state: "none", withdraw: nothing },
  } as unknown as Options;
}

let width = 1440;
beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: width <= Number(/([\d.]+)px/.exec(query)?.[1] ?? 0), media: query, addEventListener: nothing, removeEventListener: nothing }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("a panel that takes the right rail", () => {
  it.each([
    ["flat", "choosing"], ["hex", "choosing"], ["neural", "choosing"], ["flat", "adding"],
  ] as const)("leaves the list open in %s while %s a concept where the map keeps room beside it, and folds it where it does not", (view, doing) => {
    writeMapView(view);
    const listAt = (px: number) => {
      width = px;
      const { result, unmount } = renderHook(() => useTopologyIndexPresentation(optionsOf({ selected: doing === "choosing", creating: doing === "adding" })));
      const state = result.current.renderedIndexState;
      unmount();
      return state;
    };
    expect([listAt(1440), listAt(1280), listAt(1040)]).toEqual(["expanded", "expanded", "collapsed"]);
  });
});

it("folds the list from the first draw of an address that asks the agent for the main flows", () => {
  width = 1440;
  const states: string[] = [];
  renderHook(() => states.push(useTopologyIndexPresentation(optionsOf({ asksFlows: true })).renderedIndexState));
  expect(new Set(states)).toEqual(new Set(["collapsed"]));
});
