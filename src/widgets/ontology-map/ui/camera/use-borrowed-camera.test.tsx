import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { axesAt, type CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import type { OntologyMapTokens } from "../../tokens/read-map-tokens";
import type { TopologyWorld } from "../world/topology-world";

const tokens = vi.hoisted(() => ({
  overviewEntryRatio: 0.95, cameraScaleMin: 0.24, cameraScaleMax: 2.6, cameraSmallGraphScaleMax: 1.3,
  safeInsetLeft: 0, safeInsetRight: 0, safeInsetTop: 0, safeInsetBottom: 0,
}) as unknown as OntologyMapTokens);
vi.mock("../../tokens/topology-read-tokens", () => ({ readOntologyMapTokensOrNull: () => tokens }));

import { useBorrowedCamera } from "./use-borrowed-camera";

type Deps = Parameters<typeof useBorrowedCamera>[0];
const ref = <T,>(current: T) => ({ current });
const before: CameraTarget = { tx: 40, ty: -20, tscale: 0.8 };
const framed: CameraTarget = { tx: 300, ty: 90, tscale: 1.6 };

/** The map with `first` open, and a way to change what is open as the page does. */
function mapWith(first: Partial<Deps> = {}) {
  const bounds = { minX: -100, minY: -100, maxX: 100, maxY: 100 };
  const deps = {
    mapLensKind: "recent", constellationFocusId: null, lensOpen: false, focusedSlug: null, inspecting: "", onSideInsetsChangeRef: ref(null),
    dataSourceKey: "shop", relayoutToken: 0, fitViewToken: 0, roomFitToken: 0, indexExpanded: true, initialFitTokensRef: ref({ relayout: 0, fitView: 0 }),
    runOverviewFit: vi.fn(), runSpotlightFitRef: ref(vi.fn(() => true)), beginCameraTween: vi.fn(), cameraTokens: <T,>(value: T) => value,
    cameraRef: ref(axesAt(framed)), reducedMotionRef: ref(false), cameraTargetRef: ref({ ...before }), userDrivenCameraRef: ref(true), cameraGestureRevisionRef: ref(3), dampingRef: ref(1), cameraAngularFreqRef: ref(null),
    lastActiveMsRef: ref(0), focusLeashPxRef: ref(null), selectionCameraRef: ref(null), domeRuntimeRef: ref(null), realmTransitionRef: ref({ phase: "idle" }),
    worldRef: ref({ nodes: [], nodeById: new Map(), bounds, spineBounds: bounds } as unknown as TopologyWorld), viewportRef: ref({ width: 1200, height: 800, dpr: 1 }),
    overviewFitRef: ref("full"), expandedParentsRef: ref(new Set()), clusteredIdsRef: ref(new Set()),
    ...first,
  } as unknown as Deps;
  let now: Partial<Deps> = {};
  const view = renderHook((more: Partial<Deps>) => useBorrowedCamera({ ...deps, ...more }), { initialProps: now });
  const page = (more: Partial<Deps>) => view.rerender((now = { ...now, ...more }));
  /** The view frames itself, as a path, a set and a lens do. */
  const frame = () => {
    deps.cameraTargetRef.current = { ...framed };
    deps.userDrivenCameraRef.current = false;
  };
  return { deps, page, frame, map: view.result };
}

describe.each([
  ["a path", { mapLensKind: "path" }, { mapLensKind: "recent" }],
  ["the workarounds lens", { lensOpen: true }, { lensOpen: false }],
  ["a set, closed or deleted,", { mapLensKind: "constellation", constellationFocusId: "s" }, { mapLensKind: "recent", constellationFocusId: null }],
] as [string, Partial<Deps>, Partial<Deps>][])("%s", (_, open, close) => {
  it("gives back the place the person had when it closes", () => {
    const { deps, page, frame } = mapWith();
    page(open);
    frame();
    page(close);
    expect(deps.cameraTargetRef.current).toEqual(before);
    expect(deps.userDrivenCameraRef.current).toBe(true);
    expect(deps.beginCameraTween).toHaveBeenCalledExactlyOnceWith(before);
    expect(deps.cameraRef.current).toEqual(axesAt(framed));
  });

  it("is there at once when the person asked for less motion", () => {
    const { deps, page, frame } = mapWith({ reducedMotionRef: ref(true) });
    page(open);
    frame();
    page(close);
    expect(deps.cameraRef.current).toEqual(axesAt(before));
  });

  it("leaves the map where the person moved it meanwhile", () => {
    const { deps, page, frame } = mapWith();
    page(open);
    frame();
    deps.cameraGestureRevisionRef.current += 1;
    page(close);
    expect(deps.cameraTargetRef.current).toEqual(framed);
    expect(deps.runOverviewFit).not.toHaveBeenCalled();
  });

  it("shows the whole map when the map opened on it", () => {
    const { deps, page } = mapWith(open);
    page(close);
    expect(deps.runOverviewFit).toHaveBeenCalledOnce();
  });

  it("stays on the whole map the person asked for with Fit or 0", () => {
    const byButton = mapWith();
    byButton.page(open);
    byButton.page({ fitViewToken: 1 });
    byButton.page(close);
    expect(byButton.deps.runOverviewFit).toHaveBeenCalledOnce();
    expect(byButton.deps.beginCameraTween).not.toHaveBeenCalled();
    const byKey = mapWith();
    byKey.page(open);
    byKey.map.current.letGo();
    byKey.page(close);
    expect(byKey.deps.beginCameraTween).not.toHaveBeenCalled();
  });
});

describe("the concept list opening or folding beside the map", () => {
  it("fits a map the person has not moved, and leaves one they have", () => {
    const { deps, page } = mapWith();
    page({ roomFitToken: 1, indexExpanded: false });
    expect(deps.runOverviewFit).not.toHaveBeenCalled();
    deps.userDrivenCameraRef.current = false;
    page({ roomFitToken: 2, indexExpanded: true });
    expect(deps.runOverviewFit).toHaveBeenCalledOnce();
  });

  it("frames the open path again and does not undo a place just given back", () => {
    const { deps, page, frame } = mapWith();
    deps.userDrivenCameraRef.current = false;
    page({ mapLensKind: "path" });
    frame();
    page({ roomFitToken: 1, indexExpanded: false });
    expect(deps.runSpotlightFitRef.current).toHaveBeenCalledOnce();
    page({ mapLensKind: "recent" });
    page({ roomFitToken: 2, indexExpanded: true });
    expect(deps.cameraTargetRef.current).toEqual(before);
    expect(deps.runOverviewFit).not.toHaveBeenCalled();
  });
});
