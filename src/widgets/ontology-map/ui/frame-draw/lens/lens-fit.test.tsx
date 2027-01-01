import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import type { OntologyMapTokens } from "../../../tokens/read-map-tokens";
import type { TopologyWorld } from "../../world/topology-world";
import type { MapLensMark, MapLensView } from "./lens-view";

const tokens = vi.hoisted(() => ({
  overviewEntryRatio: 0.95,
  cameraScaleMin: 0.24,
  cameraScaleMax: 2.6,
  cameraSmallGraphScaleMax: 1.3,
  cameraDampingDefault: 1,
  cameraSpringAngFreqTransition: 1,
  cameraSpringAngFreqInteractive: 1,
  safeInsetLeft: 0,
  safeInsetRight: 0,
  safeInsetTop: 0,
  safeInsetBottom: 0,
}) as unknown as OntologyMapTokens);

vi.mock("../../../tokens/topology-read-tokens", () => ({ readOntologyMapTokensOrNull: () => tokens }));

import { useTopologyCameraNavigation } from "../../camera/use-topology-camera-navigation";
import { worldToScreen } from "../../camera/topology-camera-math";
import type { LineSight } from "./lines/line-set";
import { useLensMarks } from "./use-lens-marks";

const ref = <T,>(current: T) => ({ current });

const RANKED: MapLensMark[] = [
  { conceptId: "a", count: 9, rank: 1 },
  { conceptId: "b", count: 4, rank: 2 },
  { conceptId: "far", count: 1, rank: null },
];

function lens(initial: readonly MapLensMark[] | null, fits: () => boolean = () => true, { lensFit = null, cameBack = false, wholeMap = null }: { lensFit?: readonly string[] | null; cameBack?: boolean; wholeMap?: (() => ReadonlySet<string>) | null } = {}) {
  const deps = {
    flatDialRef: ref<{ lens: MapLensView | null }>({ lens: null }),
    lensFitIdsRef: ref<ReadonlySet<string> | null>(null),
    lensLitIdsRef: ref<ReadonlySet<string> | null>(null),
    userDrivenCameraRef: ref(false),
    cameraGestureRevisionRef: ref(0), heldCamera: { target: () => null },
    lastActiveMsRef: ref(0),
    reducedMotionRef: ref(false),
    runSpotlightFitRef: ref<(() => boolean) | null>(vi.fn(fits)),
    pendingSpotlightFitRef: ref(false),
    lineSightRef: ref<LineSight>({ wanted: null }),
  };
  deps.userDrivenCameraRef.current = cameBack;
  let props: { lensAsk: string | null; lensFit: readonly string[] | null; lensMarks: readonly MapLensMark[] | null; lensSelectedId: string | null } = { lensAsk: initial && "workarounds", lensFit, lensMarks: initial, lensSelectedId: null };
  const hook = renderHook((p: typeof props) => useLensMarks({ ...p, ...deps, wholeMap }), { initialProps: props });
  return {
    deps,
    rerender: (lensMarks: readonly MapLensMark[] | null) => hook.rerender((props = { ...props, lensMarks, lensAsk: lensMarks && (props.lensAsk ?? "workarounds") })),
    ask: (lensAsk: string, fit: readonly string[] | null = props.lensFit) => hook.rerender((props = { ...props, lensAsk, lensFit: fit })),
    select: (lensSelectedId: string | null) => hook.rerender((props = { ...props, lensSelectedId })),
  };
}

describe("the lens frames its ranked concepts", () => {
  it("once when it opens, not again when a replay re-ranks, and again after it closes and opens", () => {
    const { deps, rerender } = lens(RANKED);
    const fit = deps.runSpotlightFitRef.current!;
    expect(fit).toHaveBeenCalledTimes(1);
    expect([...deps.lensFitIdsRef.current!]).toEqual(["a", "b"]);
    rerender([{ conceptId: "b", count: 5, rank: 1 }, { conceptId: "a", count: 3, rank: 2 }]);
    expect(fit).toHaveBeenCalledTimes(1);
    rerender(null);
    expect(deps.lensFitIdsRef.current).toBeNull();
    rerender(RANKED);
    expect(fit).toHaveBeenCalledTimes(2);
  });

  it("leaves the camera where a person moved it while the count was still under way, and frames the next thing asked", () => {
    const { deps, rerender, ask } = lens([]);
    const fit = deps.runSpotlightFitRef.current!;
    deps.cameraGestureRevisionRef.current += 1;
    rerender(RANKED);
    expect(fit).not.toHaveBeenCalled();
    ask("another turn");
    expect(fit).toHaveBeenCalledTimes(1);
  });

  it("waits for a ranked concept when it opens with none counted yet, and records the debt while the map is not ready", () => {
    const { deps, rerender } = lens([], () => false);
    const fit = deps.runSpotlightFitRef.current!;
    expect(fit).not.toHaveBeenCalled();
    rerender(RANKED);
    expect(fit).toHaveBeenCalledTimes(1);
    expect(deps.pendingSpotlightFitRef.current).toBe(true);
  });

  it("frames only what it was opened for, and keeps to it as new marks come", () => {
    const { deps, rerender } = lens(RANKED, () => true, { lensFit: ["b", "far"] });
    expect(deps.runSpotlightFitRef.current).toHaveBeenCalledTimes(1);
    expect([...deps.lensFitIdsRef.current!]).toEqual(["b", "far"]);
    expect([...deps.lensLitIdsRef.current!]).toEqual(["b", "far"]);
    rerender([...RANKED]);
    expect([...deps.lensFitIdsRef.current!]).toEqual(["b", "far"]);
    rerender(null);
    rerender(RANKED);
    expect([...deps.lensFitIdsRef.current!]).toEqual(["b", "far"]);
  });

  it("looks for what is asked later, or on a map come back to, and moves only where that is out of sight", () => {
    for (const { deps, ask } of [lens(RANKED), lens(RANKED, () => true, { lensFit: ["b", "far"], cameBack: true })]) {
      const fit = deps.runSpotlightFitRef.current!;
      const before = vi.mocked(fit).mock.calls.length;
      ask("outside a", ["a", "far"]);
      expect(fit).toHaveBeenCalledTimes(before);
      const { ends, show } = deps.lineSightRef.current.wanted!;
      expect(ends).toEqual(["a", "far"]);
      show();
      expect(fit).toHaveBeenCalledTimes(before + 1);
      expect([...deps.lensFitIdsRef.current!]).toEqual(["a", "far"]);
    }
  });

  it("frames all of them for one that stands alone, and keeps to all once it was found in sight", () => {
    const { deps } = lens(RANKED, () => true, { lensFit: ["b"] });
    expect([...deps.lensFitIdsRef.current!]).toEqual(["a", "b"]);
    const later = lens(RANKED, () => true, { lensFit: ["b", "far"] });
    later.ask("outside a", ["a"]);
    later.deps.lineSightRef.current.wanted!.keep();
    expect([...later.deps.lensFitIdsRef.current!]).toEqual(["a", "b"]);
  });

  it("keeps the whole map in frame while its lines have one end between them, and frames two ends alone", () => {
    const wholeMap = () => new Set(["a", "b", "far", "home"]);
    const { deps, rerender } = lens([RANKED[0]!], () => true, { wholeMap });
    expect([...deps.lensFitIdsRef.current!]).toEqual(["a", "b", "far", "home"]);
    expect([...deps.lensLitIdsRef.current!]).toEqual(["a"]);
    rerender(RANKED);
    expect([...deps.lensFitIdsRef.current!]).toEqual(["a", "b"]);
    expect([...lens([RANKED[0]!]).deps.lensFitIdsRef.current!]).toEqual(["a"]);
  });

  it("keeps to what was found in sight, as the room beside it changes", () => {
    const { deps, ask, rerender } = lens(RANKED, () => true, { lensFit: ["b", "far"] });
    ask("outside a", ["a", "far"]);
    deps.lineSightRef.current.wanted!.keep();
    expect(deps.runSpotlightFitRef.current).toHaveBeenCalledTimes(1);
    expect([...deps.lensFitIdsRef.current!]).toEqual(["a", "far"]);
    rerender([...RANKED]);
    expect([...deps.lensLitIdsRef.current!]).toEqual(["a", "far"]);
  });

  it("does not take the camera back from a person who moved it after the choice", () => {
    const { deps, ask } = lens(RANKED);
    ask("outside a", ["a", "far"]);
    deps.cameraGestureRevisionRef.current += 1;
    deps.lineSightRef.current.wanted!.show();
    expect(deps.runSpotlightFitRef.current).toHaveBeenCalledTimes(1);
  });

  it("aims the camera at the ranked concepts and leaves a counted unranked one far away out of the frame", () => {
    const deps = navigation(ref(null));
    renderHook(() => useTopologyCameraNavigation(deps));
    expect(deps.runSpotlightFitRef.current!()).toBe(true);
    const target = deps.cameraTargetRef.current;
    expect(target.tx).toBeCloseTo(200);
    expect(target.ty).toBeCloseTo(20);
    expect(deps.beginCameraTween).toHaveBeenCalledWith(target);
  });

  it("frames the ranked concepts below the map's safe top and above a strip standing over its bottom", () => {
    const at = (el: HTMLElement, x: number, y: number, width: number, height: number) => {
      el.getBoundingClientRect = () => ({ x, y, left: x, top: y, width, height, right: x + width, bottom: y + height, toJSON: () => null });
      document.body.append(el);
      return el;
    };
    const canvas = at(document.createElement("canvas"), 0, 0, 1200, 800) as HTMLCanvasElement;
    const strip = at(document.createElement("section"), 300, 560, 600, 160);
    strip.setAttribute("data-map-fit-obstacle", "bottom");
    // The overlay draws a rank only below the safe top (`paintLensOverlay`).
    Object.assign(tokens, { safeInsetTop: 148, safeInsetBottom: 96 });
    try {
      const deps = navigation(ref(canvas));
      renderHook(() => useTopologyCameraNavigation(deps));
      expect(deps.runSpotlightFitRef.current!()).toBe(true);
      const t = deps.cameraTargetRef.current;
      const camera = { x: { value: t.tx, velocity: 0 }, y: { value: t.ty, velocity: 0 }, scale: { value: t.tscale, velocity: 0 } };
      // The ranked concepts with the fit's own pad (48 world units at least) end above the strip.
      expect(worldToScreen(camera, 1200, 800, 200, 40 + 48).y).toBeLessThanOrEqual(560);
      expect(worldToScreen(camera, 1200, 800, 200, 0 - 48).y).toBeGreaterThanOrEqual(148);
    } finally {
      Object.assign(tokens, { safeInsetTop: 0, safeInsetBottom: 0 });
      canvas.remove();
      strip.remove();
    }
  });
});

function navigation(canvasRef: { current: HTMLCanvasElement | null }) {
    const nodes = [
      { id: "a", x: 100, y: 0 },
      { id: "b", x: 300, y: 40 },
      { id: "far", x: -4_000, y: 0 },
    ];
    const bounds = { minX: -4_000, minY: 0, maxX: 300, maxY: 40 };
    return {
      worldRef: ref({ nodes, nodeById: new Map(nodes.map((n) => [n.id, n])), bounds, spineBounds: bounds } as unknown as TopologyWorld),
      viewportRef: ref({ width: 1200, height: 800, dpr: 1 }),
      hasInitializedRef: ref(true),
      canvasRef,
      realmDataRef: ref(null),
      realmTransitionRef: ref({ phase: "idle" }),
      expandedParentsRef: ref(new Set()),
      cameraTargetRef: ref<CameraTarget>({ tx: 0, ty: 0, tscale: 1 }),
      userDrivenCameraRef: ref(false),
      dampingRef: ref(1),
      cameraAngularFreqRef: ref(null),
      beginCameraTween: vi.fn(),
      domeRuntimeRef: ref(null),
      lastActiveMsRef: ref(0),
      overviewFitRef: ref("full"),
      spotlightIdsRef: ref(null),
      lensFitIdsRef: ref(new Set(["a", "b"])),
      lensLitIdsRef: ref(new Set(["a", "b"])),
      runSpotlightFitRef: ref<(() => boolean) | null>(null),
      clusteredIdsRef: ref(new Set()),
      cameraTokens: <T,>(value: T) => value,
      overviewScaleRef: ref(1),
      mapLensKindRef: ref("recent"),
      pathKey: null,
      constellationFocusId: null,
      cameraTweenRef: ref(null),
      cameraRef: ref(null),
      spotlightFitToken: 0,
      lastProcessedSpotlightFitTokenRef: ref(0),
      pendingSpotlightFitRef: ref(false),
      focusedSlugRef: ref(null),
      selectedEdgeRef: ref(null),
      domeFocusPendingRef: ref(null),
      reframeViewportRef: ref(null),
      selectionCameraRef: ref(null),
      cameraGestureRevisionRef: ref(0),
    } as unknown as Parameters<typeof useTopologyCameraNavigation>[0] & { runSpotlightFitRef: { current: (() => boolean) | null }; cameraTargetRef: { current: CameraTarget }; beginCameraTween: ReturnType<typeof vi.fn> };
}

describe("the lens's selection", () => {
  it("reaches the frames and wakes them, stays through new counts, and leaves when let go", () => {
    const { deps, rerender, select } = lens(RANKED);
    deps.lastActiveMsRef.current = 0;
    select("b");
    expect(deps.flatDialRef.current.lens!.selectedId).toBe("b");
    expect(deps.lastActiveMsRef.current).toBeGreaterThan(0);
    rerender([{ conceptId: "b", count: 5, rank: 1 }]);
    expect(deps.flatDialRef.current.lens!.selectedId).toBe("b");
    select(null);
    expect(deps.flatDialRef.current.lens!.selectedId).toBeNull();
  });
});
