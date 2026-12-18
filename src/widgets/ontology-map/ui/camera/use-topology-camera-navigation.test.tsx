import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import { createDomeRuntime } from "../../model/dome-view/runtime";
import type { DomeModel } from "../../model/dome-view/dome-shapes";
import type { OntologyMapTokens } from "../../tokens/read-map-tokens";
import type { TopologyWorld } from "../world/topology-world";

const tokens = vi.hoisted(() => ({
  overviewEntryRatio: 0.95,
  cameraScaleMin: 0.24,
  cameraScaleMax: 2.6,
  cameraSmallGraphScaleMax: 1.3,
  safeInsetLeft: 0,
  safeInsetRight: 0,
  safeInsetTop: 0,
  safeInsetBottom: 0,
}) as unknown as OntologyMapTokens);

vi.mock("../../tokens/topology-read-tokens", () => ({ readOntologyMapTokensOrNull: () => tokens }));

import { useTopologyCameraNavigation } from "./use-topology-camera-navigation";

const ref = <T,>(current: T) => ({ current });

/** The map after a resize in Neural, with this concept selected. */
function resizedNeural(selected: string | null) {
  const dome = createDomeRuntime({ coords: new Map() } as unknown as DomeModel);
  dome.active = true;
  const bounds = { minX: -100, minY: -100, maxX: 100, maxY: 100 };
  const deps = {
    runOverviewFit: vi.fn(),
    worldRef: ref({ nodes: [], nodeById: new Map(), bounds, spineBounds: bounds } as unknown as TopologyWorld),
    viewportRef: ref({ width: 1200, height: 800, dpr: 1 }),
    hasInitializedRef: ref(true),
    canvasRef: ref(null),
    realmDataRef: ref(null),
    realmTransitionRef: ref({ phase: "idle" }),
    expandedParentsRef: ref(new Set()),
    cameraTargetRef: ref<CameraTarget>({ tx: 0, ty: 0, tscale: 1 }),
    userDrivenCameraRef: ref(false),
    dampingRef: ref(1),
    cameraAngularFreqRef: ref(null),
    beginCameraTween: vi.fn(),
    domeRuntimeRef: ref(dome),
    lastActiveMsRef: ref(0),
    overviewFitRef: ref("full"),
    spotlightIdsRef: ref(null),
    runSpotlightFitRef: ref(null),
    clusteredIdsRef: ref(new Set()),
    cameraTokens: <T,>(value: T) => value,
    overviewScaleRef: ref(1),
    initialFitTokensRef: ref({ relayout: 0, fitView: 0 }),
    relayoutToken: 0,
    fitViewToken: 0,
    mapLensKindRef: ref("recent"),
    constellationFocusId: null,
    constellationCameraRef: ref(null),
    dataSourceKey: null,
    cameraTweenRef: ref(null),
    cameraRef: ref(null),
    spotlightFitToken: 0,
    lastProcessedSpotlightFitTokenRef: ref(0),
    pendingSpotlightFitRef: ref(false),
    previousConstellationFocusIdRef: ref(null),
    focusedSlugRef: ref(selected),
    selectedEdgeRef: ref(null),
    domeFocusPendingRef: ref(null),
    reframeViewportRef: ref(null),
    selectionCameraRef: ref(null),
    cameraGestureRevisionRef: ref(0),
  } as unknown as Parameters<typeof useTopologyCameraNavigation>[0];
  renderHook(() => useTopologyCameraNavigation(deps));
  const reframe = deps.reframeViewportRef.current!;
  return { deps, dome, reframe };
}

describe("useTopologyCameraNavigation: a resize in Neural", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("tells the frame loop that the selection's check comes from a resize, not from a click", () => {
    const { deps, dome, reframe } = resizedNeural("a");
    expect(reframe("tracking")).toBe(false);
    expect(dome.flyRequest, "while the size still changes").toBeNull();
    expect(reframe("settled")).toBe(true);
    expect(dome.flyRequest).toEqual({ slug: "a", nudge: true, resized: true });
    expect(deps.domeFocusPendingRef.current).toBeNull();
  });

  it("asks for the whole cloud when nothing is selected", () => {
    const { deps, dome, reframe } = resizedNeural(null);
    expect(reframe("settled")).toBe(true);
    expect(deps.domeFocusPendingRef.current).toEqual({ slug: null });
    expect(dome.flyRequest).toBeNull();
  });

  it("flies again to a concept the person had flown to", () => {
    const { dome, reframe } = resizedNeural("a");
    dome.flight = { slug: "a", returnYaw: 0, returnPitch: 0, returnCamera: { tx: 0, ty: 0, tscale: 1 } };
    expect(reframe("settled")).toBe(true);
    expect(dome.flyRequest).toEqual({ slug: "a" });
  });
});
