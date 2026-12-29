import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import type { MapSelection, SelectionCamera } from "../../model/camera/flat-selection-camera";
import type { OntologyMapTokens } from "../../tokens/read-map-tokens";
import { computeOverviewCameraTarget } from "./target/fit-targets";
import { type FocusLeashPx } from "./target/pan-leash";
import type { TopologyWorld } from "../world/topology-world";

const tokens = vi.hoisted(
  () =>
    ({
      overviewEntryRatio: 0.95,
      cameraScaleMin: 0.24,
      cameraScaleMax: 2.6,
      cameraSmallGraphScaleMax: 1.3,
      cameraMinZoomRatio: 0.5,
      cameraMaxZoomRatio: 3.2,
      focusMaxZoomRatio: 1.8,
      focusBboxMargin: 1.15,
      cameraFocusPanMargin: 180,
      cameraPanLeash: 0,
      cameraDampingDefault: 1,
      cameraSpringAngFreqTransition: 4.7,
      safeInsetLeft: 0,
      safeInsetRight: 0,
      safeInsetTop: 0,
      safeInsetBottom: 0,
      radiusProject: 25,
      radiusDomain: 17,
      radiusCapability: 11,
      radiusElement: 7,
      edgePulseSpeed: 0,
      edgePulseSpeedEgo: 0,
      emphasisRiseTau: 0.1,
      emphasisDecayTau: 0.2,
      focusDimTau: 0.2,
      egoRevealRiseTau: 0.1,
      egoRevealDecayTau: 0.2,
    }) as unknown as OntologyMapTokens);

vi.mock("../../tokens/topology-read-tokens", () => ({ readOntologyMapTokensOrNull: () => tokens }));
vi.mock("../../render/edge-fireflies", async () => {
  const actual = await vi.importActual<typeof import("../../render/edge-fireflies")>("../../render/edge-fireflies");
  return { ...actual, updateParticles: vi.fn() };
});

import { stepTopologyPhysics } from "../frame-loop/topology-physics-step";
import { armTierAssembly, FLAT_TIER_TIMING, stepTierAssembly } from "../../morph/tier-assembly";
import { useTopologyFocusNavigation } from "./use-topology-focus-navigation";
import * as branchFrame from "./branch-frame/target";
import * as selectionMargin from "./branch-frame/selection-margin";

type Kind = "project" | "domain" | "capability";

function world(): TopologyWorld {
  const at: Record<string, { x: number; y: number; kind: Kind; parentId: string | null;
    }> = {
    p: { x: 0, y: 0, kind: "project", parentId: null },
    west: { x: -1500, y: 0, kind: "domain", parentId: "p" },
    east: { x: 1500, y: 0, kind: "domain", parentId: "p" },
    f: { x: 800, y: 0, kind: "capability", parentId: "east" },
    far: { x: -1400, y: 0, kind: "capability", parentId: "west" },
  };
  const nodeById = new Map(
    Object.entries(at).map(([id, v]) => [
      id,
      { id, kind: v.kind, label: id, x: v.x, y: v.y, homeX: v.x, homeY: v.y, parentId: v.parentId, isHub: false, fresh: false, stale: false, count: 0, magnitudeScale: 1 }
    ]));
  const spine = { minX: -1525, minY: -25, maxX: 1525, maxY: 25 };
  return {
    nodes: [...nodeById.values()],
    nodeById,
    edges: [],
    edgeIndexByNode: new Map(),
    neighborMap: new Map([
      ["f", new Set(["east", "far"])],
      ["east", new Set(["f"])],
      ["far", new Set(["f"])]
        ]),
    childrenByParent: new Map([
      ["p", ["west", "east"]],
      ["west", ["far"]],
      ["east", ["f"]]
        ]),
    clusterMetaByParent: new Map(),
    brightStarIds: new Set(),
    bounds: spine,
    spineBounds: spine,
  } as unknown as TopologyWorld;
}

/** `world()` drawn as the Flat graph, its dial scene carrying what an overview fit reads. */
function flatGraphWorld(): TopologyWorld {
  const base = world();
  const dial = { scene: { graph: {}, extent: base.bounds }, overviewPadPx: { left: 0, right: 0, top: 0, bottom: 0 }, model: { projectId: "p" } };
  return { ...base, dial } as unknown as TopologyWorld;
}

describe("useTopologyFocusNavigation", () => {
  /** What the map's frame loop holds: a selection waiting to land in its next frame. */
  let pendingFocusRef: { current: (() => boolean) | null } = { current: null };
  /** One map frame: the loop asks the waiting selection, as `useTopologyFrameLoop` does after drawing. */
  const frame = () => {
    pendingFocusRef.current?.();
  };

  beforeEach(() => {
    pendingFocusRef = { current: null };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const ref = <T,>(current: T) => ({ current });
  const axes = (x: number, y: number, scale: number) => ({
    x: { value: x, velocity: 0 }, y: { value: y, velocity: 0 }, scale: { value: scale, velocity: 0 },
  });

  function setup(overrides: Partial<Parameters<typeof useTopologyFocusNavigation>[0]> = {}, initial: string | null = null) {
    const deps = {
      lastFocusedSlugRef: ref<string | null>(null),
      egoRevealBatchesRef: ref(1),
      selectionPulseRef: ref(null),
      cameraTargetRef: ref<CameraTarget>({ tx: 0, ty: 0, tscale: 1 }),
      cameraRef: ref(axes(0, 0, 1)),
      constellationFocusId: null,
      cameraGestureRevisionRef: ref(0),
      userDrivenCameraRef: ref(false),
      dampingRef: ref(1),
      cameraAngularFreqRef: ref<number | null>(null),
      lastActiveMsRef: ref(0),
      pendingFocusRef,
      beginCameraTween: vi.fn(),
      focusedSlugRef: ref<string | null>(null),
      canvasRef: ref(null),
      worldRef: ref<TopologyWorld | null>(world()),
      viewportRef: ref({ width: 1200, height: 800, dpr: 1 }),
      overviewScaleRef: ref(1),
      view3dRef: ref(false),
      realmTransitionRef: ref({ phase: "idle" }),
      domeRuntimeRef: ref(null),
      realmDataRef: ref(null),
      expandedParentsRef: ref<ReadonlySet<string>>(new Set()),
      cameraTokens: <T,>(t: T) => t,
      focusLeashPxRef: ref<FocusLeashPx | null>(null),
      overviewFitRef: ref<"full" | "spine">("spine"),
      clusteredIdsRef: ref<ReadonlySet<string>>(new Set()),
      mapLensKindRef: ref("recent"),
      heldCamera: { target: () => null, neural: () => null, letGo: () => {}, left: () => null, forgetLeft: () => {} },
      spotlightIdsRef: ref(null),
      selectionCameraRef: ref<SelectionCamera | null>(null),
      selectionSourceRef: ref<MapSelection | null>(null),
      ...overrides,
    } as unknown as Parameters<typeof useTopologyFocusNavigation>[0];
    const hook = renderHook((focusedSlug: string | null) => useTopologyFocusNavigation({ ...deps, focusedSlug }), {
      initialProps: initial,
    });
    const select = (slug: string | null, { click = false } = {}) => {
      if (click && slug !== null) deps.selectionSourceRef.current = { slug, source: "canvas-click", from: { ...deps.cameraTargetRef.current } };
      deps.focusedSlugRef.current = slug;
      hook.rerender(slug);
      frame();
    };
    return { deps, hook, select };
  }

  it("frames an initial deep link but recomputes the current overview when it is deselected", () => {
    let left = 0;
    const unfinishedEntry = { tx: 900, ty: 200, tscale: 0.8 };
    const { deps, select } = setup({ lastFocusedSlugRef: ref("f"), cameraTargetRef: ref(unfinishedEntry),
      overviewFitRef: ref("full"), cameraTokens: <T,>(t: T) => ({ ...t, safeInsetLeft: left }),
    }, "f");
    frame();
    expect(deps.beginCameraTween).toHaveBeenCalled();
    expect(deps.selectionCameraRef.current).toBeNull();
    left = 300;
    select(null);
    const world = deps.worldRef.current!;
    expect(deps.cameraTargetRef.current).toEqual(computeOverviewCameraTarget(world.bounds, 1200, 800, { ...tokens, safeInsetLeft: left }, world.nodes.length));
  });

  it("returns the first user search to the exact view it left", () => {
    const before = { tx: 123, ty: -47, tscale: 0.8 };
    const { deps, select } = setup({ cameraTargetRef: ref({ ...before }) });
    select("f");
    expect(deps.selectionCameraRef.current?.restore).toEqual(before);
    select(null);
    expect(deps.cameraTargetRef.current).toEqual(before);
  });

  it("allows a searched branch camera to rest beyond the default focus leash", () => {
    const target = { tx: 0, ty: 0, tscale: 1 };
    vi.spyOn(branchFrame, "branchFocusTarget").mockReturnValue(target);
    const { deps, select } = setup();
    select("east");
    expect(deps.cameraTargetRef.current).toEqual(target);
    expect(deps.focusLeashPxRef.current!.x).toBeGreaterThan(Math.abs(1500 - target.tx) * target.tscale);
  });

  it("lets the camera reach a selection's place clear of a panel that widened over it", () => {
    let right = 300;
    const { deps, hook, select } = setup({ selectionReframeToken: 0, cameraTargetRef: ref({ tx: 800, ty: 0, tscale: 1 }), cameraTokens: <T,>(t: T) => ({ ...t, safeInsetRight: right }) });
    select("f", { click: true });
    right = 1000;
    deps.selectionReframeToken = 1;
    hook.rerender("f");
    const target = deps.cameraTargetRef.current;
    expect(target.tx).toBeGreaterThan(800);
    expect(deps.focusLeashPxRef.current!.x).toBeGreaterThan(Math.abs(800 - target.tx) * target.tscale);
  });

  it("waits for scoped entry to finish before framing an initial selected capability", () => {
    const phase = ref({ phase: "entering" });
    const { deps } = setup({ realmTransitionRef: phase as never }, "f");
    frame();
    expect(deps.beginCameraTween).not.toHaveBeenCalled();
    expect(deps.lastFocusedSlugRef.current).toBeNull();
    phase.current.phase = "active";
    frame();
    expect(deps.beginCameraTween).toHaveBeenCalled();
  });

  it("preserves selection and deselection framing inside an active 3D realm", () => {
    const { deps, select } = setup({ view3dRef: ref(true), realmTransitionRef: ref({ phase: "active" }) as never });
    select("f");
    expect(deps.beginCameraTween).toHaveBeenCalledTimes(1);
    expect(deps.lastFocusedSlugRef.current).toBe("f");
    select(null);
    expect(deps.beginCameraTween).toHaveBeenCalledTimes(2);
    expect(deps.lastFocusedSlugRef.current).toBeNull();
  });

  it("does not apply a pending Flat focus after switching to 3D", () => {
    const worldRef = ref<TopologyWorld | null>(null);
    const view3dRef = ref(false);
    const { deps, hook } = setup({ worldRef, view3dRef });
    deps.focusedSlugRef.current = "f";
    hook.rerender("f");
    frame();
    worldRef.current = world();
    view3dRef.current = true;
    frame();
    expect(deps.beginCameraTween).not.toHaveBeenCalled();
  });

  it("waits for search modal isolation to release before measuring the selected map", () => {
    const shell = document.createElement("div");
    const canvas = document.createElement("canvas");
    shell.append(canvas);
    shell.setAttribute("aria-hidden", "true");
    const measured = vi.fn();
    const cameraTokens = <T,>(t: T) => { measured(); return { ...t, safeInsetLeft: 324 }; };
    const { deps, select } = setup({ canvasRef: ref(canvas), cameraTokens });
    select("f");
    expect(measured).not.toHaveBeenCalled();
    expect(deps.beginCameraTween).not.toHaveBeenCalled();
    expect(deps.lastFocusedSlugRef.current).toBeNull();
    shell.removeAttribute("aria-hidden");
    frame();
    expect(measured).toHaveBeenCalledTimes(1);
    expect(deps.beginCameraTween).toHaveBeenCalledTimes(1);
    expect(deps.lastFocusedSlugRef.current).toBe("f");
  });

  it("asks no frames of its own while a cover holds the map, and the cover's lifting wakes the map to land it", async () => {
    const requested = vi.spyOn(window, "requestAnimationFrame");
    const shell = document.createElement("div");
    const canvas = document.createElement("canvas");
    shell.append(canvas);
    shell.setAttribute("aria-hidden", "true");
    document.body.append(shell);
    const { deps, select } = setup({ canvasRef: ref(canvas) });
    select("f");
    frame();
    expect(requested).not.toHaveBeenCalled();
    deps.lastActiveMsRef.current = 0;
    shell.removeAttribute("aria-hidden");
    await Promise.resolve();
    expect(deps.lastActiveMsRef.current).toBeGreaterThan(0);
    frame();
    expect(deps.lastFocusedSlugRef.current).toBe("f");
    expect(pendingFocusRef.current).toBeNull();
    shell.remove();
  });

  it("waits for the selected node's world instead of consuming a deep link before it exists", () => {
    const worldRef = ref<TopologyWorld | null>(null);
    const { deps, hook } = setup({ worldRef });
    deps.focusedSlugRef.current = "f";
    hook.rerender("f");
    frame();
    expect(deps.lastFocusedSlugRef.current).toBeNull();
    expect(deps.beginCameraTween).not.toHaveBeenCalled();
    worldRef.current = world();
    frame();
    expect(deps.lastFocusedSlugRef.current).toBe("f");
    expect(deps.beginCameraTween).toHaveBeenCalled();
  });

  it("releases the closing inspector's label exclusion on deselect", () => {
    const panelInsetsRef = ref<{ left: number; right: number } | null>({ left: 300, right: 400 });
    const { select } = setup({ panelInsetsRef });
    select("p", { click: true });
    select(null);
    expect(panelInsetsRef.current?.right).toBe(tokens.safeInsetRight);
  });

  it("does not re-reserve a closing inspector after a manual pan", () => {
    const panelInsetsRef = ref<{ left: number; right: number } | null>({ left: 0, right: 400 });
    const { deps, select } = setup({ panelInsetsRef, cameraTokens: <T,>(t: T) => {
      panelInsetsRef.current = { left: 0, right: 400 };
      return { ...t, safeInsetRight: 400 };
    } });
    select("f", { click: true });
    deps.cameraTargetRef.current = { tx: 900, ty: 50, tscale: 1.4 };
    deps.cameraGestureRevisionRef.current++;
    deps.userDrivenCameraRef.current = true;
    select(null);
    expect(panelInsetsRef.current?.right).toBe(tokens.safeInsetRight);
  });

  it("remeasures the inspector after a fly action selects its domain", () => {
    let right = 0;
    const { deps, hook, select } = setup({ cameraTokens: <T,>(t: T) => ({ ...t, safeInsetRight: right }) });
    hook.result.current.flyToNode("east");
    const before = { ...deps.cameraTargetRef.current };
    right = 400;
    select("east");
    expect(deps.beginCameraTween).toHaveBeenCalledTimes(2);
    expect(deps.cameraTargetRef.current).not.toEqual(before);
    expect(deps.selectionCameraRef.current?.framed).toBe(true);
  });

  it("does not replace the saved return camera when realm exit restores the selected root", () => {
    const { deps, select } = setup();
    deps.cameraTargetRef.current = { tx: 130, ty: -75, tscale: 0.7 };
    deps.realmTransitionRef.current = { phase: "exiting", rootId: "f", startMs: 0, durationMs: 800 };
    select("f");
    expect(deps.beginCameraTween).not.toHaveBeenCalled();
    expect(deps.cameraTargetRef.current).toEqual({ tx: 130, ty: -75, tscale: 0.7 });
  });

  it("a click selects without moving the camera when the node already sits in the free map", () => {
    const { deps, select } = setup();
    select("p", { click: true });
    expect(deps.beginCameraTween).not.toHaveBeenCalled();
    expect(deps.cameraTargetRef.current).toEqual({ tx: 0, ty: 0, tscale: 1 });
  });

  it("a click under the panel slides sideways at the same scale on the canvas spring, and one deselect slides it back exactly", () => {
    const { deps, select } = setup({ cameraTokens: <T,>(t: T) => ({ ...t, safeInsetRight: 400 }) });
    select("f", { click: true });
    expect(deps.cameraTargetRef.current).toEqual({ tx: 664, ty: 0, tscale: 1 });
    expect(deps.beginCameraTween).toHaveBeenLastCalledWith({ tx: 664, ty: 0, tscale: 1 }, undefined, "spring");
    select(null);
    expect(deps.cameraTargetRef.current).toEqual({ tx: 0, ty: 0, tscale: 1 });
    expect(deps.beginCameraTween).toHaveBeenLastCalledWith({ tx: 0, ty: 0, tscale: 1 }, undefined, "spring");
  });

  it("a deselect never takes back a view the reader moved after the click", () => {
    const { deps, select } = setup({ cameraTokens: <T,>(t: T) => ({ ...t, safeInsetRight: 400 }) });
    select("f", { click: true });
    deps.cameraTargetRef.current = { tx: 700, ty: 40, tscale: 1.4 };
    vi.mocked(deps.beginCameraTween).mockClear();
    select(null);
    expect(deps.beginCameraTween).not.toHaveBeenCalled();
    expect(deps.cameraTargetRef.current).toEqual({ tx: 700, ty: 40, tscale: 1.4 });
  });

  it("a pan the focus leash held short stays where the reader sees it after the deselect", () => {
    for (const seenX of [350, 700]) {
      const { deps, select } = setup();
      select("f");
      deps.cameraTargetRef.current = { tx: 300, ty: 0, tscale: 1.4 };
      deps.cameraRef.current = axes(seenX, 0, 1.4);
      deps.cameraGestureRevisionRef.current += 1;
      vi.mocked(deps.beginCameraTween).mockClear();
      select(null);
      expect(deps.beginCameraTween).not.toHaveBeenCalled();
      const tx = deps.cameraTargetRef.current.tx;
      if (seenX === 350) expect(tx).toBe(350);
      else expect(tx > 300 && tx < 700).toBe(true);
      expect(deps.cameraTargetRef.current.tscale).toBe(1.4);
    }
  });

  it("framing a node is its own gesture, and the deselect after it returns past the click's slide", () => {
    const { deps, hook, select } = setup({ cameraTokens: <T,>(t: T) => ({ ...t, safeInsetRight: 400 }) });
    select("f", { click: true });
    hook.result.current.flyToNode("f");
    expect(deps.cameraTargetRef.current.tscale).not.toBe(1);
    expect(deps.beginCameraTween).toHaveBeenLastCalledWith(deps.cameraTargetRef.current, undefined, undefined);
    select(null);
    expect(deps.cameraTargetRef.current).toEqual({ tx: 0, ty: 0, tscale: 1 });
  });

  it("a selection from a panel link frames the node, and one deselect returns within a pixel of the view before the link", () => {
    const { deps, select } = setup();
    const before = { tx: 120, ty: -60, tscale: 1 };
    deps.cameraTargetRef.current = { ...before };
    select("p", { click: true });
    select("f");
    expect(deps.cameraTargetRef.current).not.toEqual(before);
    select(null);
    const back = deps.cameraTargetRef.current;
    expect(Math.abs(back.tx - before.tx)).toBeLessThan(1);
    expect(Math.abs(back.ty - before.ty)).toBeLessThan(1);
    expect(back.tscale).toBeCloseTo(before.tscale, 6);
  });

  it("on the Flat graph a selection from outside the canvas takes the selection frame a click takes, not the focus zoom", () => {
    const framed = { tx: 610, ty: 12, tscale: 1 };
    const slide = vi.spyOn(selectionMargin, "selectionSlideTarget").mockReturnValue(framed);
    const { deps, select } = setup({ worldRef: ref<TopologyWorld | null>(flatGraphWorld()) });
    select("f");
    expect(slide).toHaveBeenCalledTimes(1);
    expect(deps.cameraTargetRef.current).toEqual(framed);
    expect(deps.beginCameraTween).toHaveBeenLastCalledWith(framed, undefined, "spring");
  });

  it("on the Flat graph a deselect returns a view the reader has not moved, whatever made the selection", () => {
    const framed = { tx: 610, ty: 12, tscale: 0.5 };
    vi.spyOn(selectionMargin, "selectionSlideTarget").mockReturnValue(framed);
    vi.spyOn(branchFrame, "branchFocusTarget").mockReturnValue({ tx: 700, ty: 30, tscale: 1.4 });
    const before = { tx: 123, ty: -47, tscale: 0.8 };
    const sources: [string, (s: ReturnType<typeof setup>) => void][] = [
      ["a canvas click", ({ select }) => select("f", { click: true })],
      ["the explorer, search or a panel link", ({ select }) => select("f")],
      ["a double-click or Enter", ({ hook, select }) => { hook.result.current.flyToNode("f"); select("f"); }],
    ];
    for (const [name, choose] of sources) {
      const s = setup({ worldRef: ref<TopologyWorld | null>(flatGraphWorld()), cameraTargetRef: ref({ ...before }) });
      choose(s);
      expect(s.deps.cameraTargetRef.current, `${name} moves the camera`).not.toEqual(before);
      s.select(null);
      expect(s.deps.cameraTargetRef.current, name).toEqual(before);
    }
    const moved = setup({ worldRef: ref<TopologyWorld | null>(flatGraphWorld()), cameraTargetRef: ref({ ...before }) });
    moved.select("f", { click: true });
    const panned = { ...moved.deps.cameraTargetRef.current, tx: moved.deps.cameraTargetRef.current.tx + 200 };
    moved.deps.cameraTargetRef.current = panned;
    moved.deps.cameraGestureRevisionRef.current += 1;
    vi.mocked(moved.deps.beginCameraTween).mockClear();
    moved.select(null);
    expect(moved.deps.beginCameraTween, "a view the reader panned").not.toHaveBeenCalled();
    expect(moved.deps.cameraTargetRef.current).toEqual(panned);

    const arrival = setup({ worldRef: ref<TopologyWorld | null>(flatGraphWorld()), lastFocusedSlugRef: ref("f"), cameraTargetRef: ref({ ...before }), overviewFitRef: ref("full") }, "f");
    frame();
    const landed = { ...arrival.deps.cameraTargetRef.current };
    arrival.select(null);
    expect(arrival.deps.cameraTargetRef.current, "a deep link's arrival has no earlier view and goes to the overview").not.toEqual(landed);
    expect(arrival.deps.cameraTargetRef.current).not.toEqual(before);
  });

  it("on the Flat graph a selection made on the overview returns to the overview of the map as wide as it is at the deselect", () => {
    vi.spyOn(selectionMargin, "selectionSlideTarget").mockReturnValue({ tx: 610, ty: 12, tscale: 1.3 });
    // A deep link's deselect lands on the overview of a map `width` wide.
    const onOverview = (width: number) => {
      const s = setup({ worldRef: ref<TopologyWorld | null>(flatGraphWorld()), lastFocusedSlugRef: ref("f"), viewportRef: ref({ width, height: 800, dpr: 1 }) }, "f");
      frame();
      s.select(null);
      return s;
    };
    const narrowOverview = { ...onOverview(900).deps.cameraTargetRef.current };
    const wide = onOverview(1200);
    const wideOverview = { ...wide.deps.cameraTargetRef.current };
    expect(wideOverview).not.toEqual(narrowOverview);
    wide.select("f", { click: true });
    wide.deps.viewportRef.current = { width: 900, height: 800, dpr: 1 };
    wide.select(null);
    expect(wide.deps.cameraTargetRef.current).toEqual(narrowOverview);
  });

  it("a pan after a framed selection is the reader's view, and the deselect leaves it", () => {
    const { deps, hook, select } = setup();
    select("p", { click: true });
    hook.result.current.flyToNode("p");
    const panned = { ...deps.cameraTargetRef.current, tx: deps.cameraTargetRef.current.tx + 200 };
    deps.cameraTargetRef.current = panned;
    deps.cameraGestureRevisionRef.current += 1;
    vi.mocked(deps.beginCameraTween).mockClear();
    select(null);
    expect(deps.beginCameraTween).not.toHaveBeenCalled();
    expect(deps.cameraTargetRef.current).toEqual(panned);
  });

  it("a deep link framed on arrival leaves a moved view alone on deselect", () => {
    const { deps, select } = setup({ lastFocusedSlugRef: ref("f") }, "f");
    frame();
    deps.cameraTargetRef.current = { tx: 760, ty: 0, tscale: 1.3 };
    deps.userDrivenCameraRef.current = true;
    vi.mocked(deps.beginCameraTween).mockClear();
    select(null);
    expect(deps.beginCameraTween).not.toHaveBeenCalled();
    expect(deps.cameraTargetRef.current).toEqual({ tx: 760, ty: 0, tscale: 1.3 });
  });

  it("frames a selection where its concept lands, while the opening assembly is still raising it", () => {
    const landed = setup();
    landed.select("f");
    const expected = landed.deps.cameraTargetRef.current;

    // The selection lands before the frame's stages, which would otherwise settle the assembly first.
    const rising = world();
    armTierAssembly(rising, null, false, FLAT_TIER_TIMING);
    stepTierAssembly(rising, 0);
    expect(rising.nodeById.get("f")!.x).not.toBe(800);
    const { deps, select } = setup({ worldRef: ref<TopologyWorld | null>(rising) });
    select("f");
    expect(deps.cameraTargetRef.current).toEqual(expected);
    expect(rising.nodeById.get("f")!.x).toBe(800);
  });

  it("aims a selection at a camera the physics lets rest, when the overview refits in the frame before", () => {
    const cameraTargetRef = ref<CameraTarget>({ tx: 0, ty: 0, tscale: 1.157 });
    const overviewScaleRef = ref(1.218);
    const focusLeashPxRef = ref<FocusLeashPx | null>(null);
    const focusedSlugRef = ref<string | null>(null);
    const deps = {
      lastFocusedSlugRef: ref<string | null>(null),
      egoRevealBatchesRef: ref(1),
      selectionPulseRef: ref(null),
            cameraTargetRef,
      constellationFocusId: null,
      cameraGestureRevisionRef: ref(0),
      userDrivenCameraRef: ref(false),
      dampingRef: ref(1),
      cameraAngularFreqRef: ref<number | null>(null),
      lastActiveMsRef: ref(0),
      pendingFocusRef,
      beginCameraTween: vi.fn(),
      focusedSlugRef,
      canvasRef: ref(null),
      worldRef: ref<TopologyWorld | null>(world()),
      viewportRef: ref({ width: 1200, height: 800, dpr: 1 }),
      overviewScaleRef,
      view3dRef: ref(false),
      realmTransitionRef: ref({ phase: "idle" }),
      domeRuntimeRef: ref(null),
      realmDataRef: ref(null),
      expandedParentsRef: ref<ReadonlySet<string>>(new Set()),
      cameraTokens: <T,>(t: T) => t,
      focusLeashPxRef,
      overviewFitRef: ref<"full" | "spine">("spine"),
      clusteredIdsRef: ref<ReadonlySet<string>>(new Set()),
      mapLensKindRef: ref("recent"),
      heldCamera: { target: () => null, neural: () => null, letGo: () => {}, left: () => null, forgetLeft: () => {} },
      spotlightIdsRef: ref(null),
      selectionCameraRef: ref<SelectionCamera | null>(null),
      selectionSourceRef: ref(null),
    } as unknown as Parameters<typeof useTopologyFocusNavigation>[0];

    const { rerender } = renderHook((focusedSlug: string | null) => useTopologyFocusNavigation({ ...deps, focusedSlug }), {
      initialProps: null as string | null,
    });
    focusedSlugRef.current = "f";
    rerender("f");
    expect(pendingFocusRef.current).not.toBeNull();

    overviewScaleRef.current = 0.741;
    frame();

    const target = cameraTargetRef.current;
    let camera = {
      x: { value: target.tx, velocity: 0 },
      y: { value: target.ty, velocity: 0 },
      scale: { value: target.tscale, velocity: 0 },
    };
    const w = deps.worldRef.current!;
    for (let frame = 0; frame < 120; frame += 1) {
      camera = stepTopologyPhysics({
        world: w,
        camera,
        target,
        damping: 1,
        overviewScale: overviewScaleRef.current,
        tokens,
        cameraAngularFrequency: 4.7,
        dt: 1 / 60,
        now: 1000 + frame * 16,
        focusedNodeId: "f",
        pairFocusActive: false,
        hoveredNodeId: null,
        panelEmphasisNodeId: null,
        isDragging: false,
        focusLeashPx: focusLeashPxRef.current,
        reducedMotion: false,
        emphasisById: new Map(),
        rippleStartById: new Map(),
        egoRevealById: new Map(),
        focusRampById: new Map(),
        appearById: new Map(),
      }).camera;
    }
    expect(Math.abs(camera.x.value - target.tx)).toBeLessThan(1e-6);
    expect(Math.abs(camera.y.value - target.ty)).toBeLessThan(1e-6);
    expect(Math.abs(camera.scale.value - target.tscale)).toBeLessThan(1e-9);
  });
});
