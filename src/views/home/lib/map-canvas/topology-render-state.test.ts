import { describe, expect, it } from "vitest";
import {
  resolveTopologyOverlayState,
  resolveTopologyRenderState,
} from "./topology-render-state";

describe("resolveTopologyRenderState", () => {
  it("renders only the empty state when loaded topology data has zero nodes", () => {
    expect(
      resolveTopologyRenderState({ dataReady: true, totalNodes: 0 }),
    ).toEqual({
      showImmediateEmptyState: true,
      renderCanvas: false,
    });
  });

  it("keeps the canvas loader available while data is still loading", () => {
    expect(
      resolveTopologyRenderState({ dataReady: false, totalNodes: 0 }),
    ).toEqual({
      showImmediateEmptyState: false,
      renderCanvas: true,
    });
  });

  it("draws a folder's first concept, before anything is related to it", () => {
    expect(
      resolveTopologyRenderState({ dataReady: true, totalNodes: 1 }),
    ).toEqual({
      showImmediateEmptyState: false,
      renderCanvas: true,
    });
  });
});

describe("resolveTopologyOverlayState", () => {
  it("shows a filter-empty state instead of the structural empty panel when filters hide every node", () => {
    expect(
      resolveTopologyOverlayState({
        dataReady: true,
        totalNodes: 12,
        visibleNodes: 0,
        filtersActive: true,
      }),
    ).toEqual({ kind: "filter-empty" });
  });

  it("shows a sparse-filter state when filters leave one isolated visible node", () => {
    expect(
      resolveTopologyOverlayState({
        dataReady: true,
        totalNodes: 12,
        visibleNodes: 1,
        filtersActive: true,
      }),
    ).toEqual({ kind: "filter-sparse" });
  });

  it("lays nothing over a single concept the person has not filtered down to", () => {
    expect(
      resolveTopologyOverlayState({ dataReady: true, totalNodes: 1, visibleNodes: 1, filtersActive: false }),
    ).toEqual({ kind: "none" });
  });
});
