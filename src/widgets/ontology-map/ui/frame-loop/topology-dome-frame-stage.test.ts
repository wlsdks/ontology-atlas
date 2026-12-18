import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CameraAxes, CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import type { PointerMachineState } from "@/shared/lib/map-canvas/pointer/pointer-state-machine";
import { DOME_ASSEMBLE_TOTAL_MS } from "../../model/dome-view/frame";
import { buildDomeModel } from "../../model/dome-view/dome-model.fixture";
import type { DomeRuntime } from "../../model/dome-view/runtime";
import type { RealmTransitionState } from "../../model/realm/realm-transition";
import type { OntologyMapTokens } from "../../tokens/read-map-tokens";
import type { OntologyMapEdge, OntologyMapNode } from "../OntologyMap";
import { createDomeFrameStage, type DomeFrameStageSources } from "./topology-dome-frame-stage";
import { buildTopologyWorld } from "../world/drained-world.fixture";
import type { TopologyWorld } from "../world/topology-world";
import { computeOverviewCameraTarget, computeOverviewFitScale } from "../camera/target/fit-targets";
import { overviewBoundsFor } from "../camera/topology-overview-fit";
import { projectDomeCoord } from "../../model/dome-view/camera/projection";

const tokens = {
  radiusProject: 20,
  radiusDomain: 14,
  radiusCapability: 8,
  radiusElement: 5,
  layoutRingDomain: 250,
  layoutRingCapability: 145,
  layoutRingElement: 90,
  edgeBowContains: 70,
  edgeBowDepends: 92,
  edgeBlendContains: 0.46,
  edgeBlendDepends: 0.62,
  starCount: 2,
  radiusMagnitudeK: 0,
} as unknown as OntologyMapTokens;

function mapNode(id: string, kind: OntologyMapNode["kind"]): OntologyMapNode {
  return { id, kind, label: id, size: 1, x: 0, y: 0, isHub: false, ownerKey: null, recentlyUpdated: false, fullDegree: 0, descendantCount: 0 };
}

function mapEdge(source: string, target: string, kind: "contains" | "depends"): OntologyMapEdge {
  return { source, target, relationType: kind === "contains" ? "contains" : "depends_on", relationQuality: null, evidenceCount: 0, kind, declaredBySlug: null };
}

/** `extra` adds that many elements, so two worlds differ in what the cloud is built from. */
function neuralWorld(extra = 0): TopologyWorld {
  const nodes = [mapNode("p", "project")];
  const edges: OntologyMapEdge[] = [];
  for (let d = 0; d < 4; d += 1) {
    nodes.push(mapNode(`d${d}`, "domain"));
    edges.push(mapEdge("p", `d${d}`, "contains"));
  }
  for (let c = 0; c < 24; c += 1) {
    nodes.push(mapNode(`c${c}`, "capability"));
    edges.push(mapEdge(`d${c % 4}`, `c${c}`, "contains"));
  }
  for (let e = 0; e < 120 + extra; e += 1) {
    nodes.push(mapNode(`e${e}`, "element"));
    edges.push(mapEdge(`c${(e * 7) % 24}`, `e${e}`, "contains"));
    if (e % 6 === 0) edges.push(mapEdge(`e${e}`, `c${(e * 5 + 3) % 24}`, "depends"));
  }
  return buildTopologyWorld(nodes, edges, tokens);
}

function stageSources(reducedMotion = false) {
  const camera: CameraAxes = {
    x: { value: 0, velocity: 0 },
    y: { value: 0, velocity: 0 },
    scale: { value: 1, velocity: 0 },
  };
  return {
    view3dRef: { current: true as boolean },
    realmTransitionRef: { current: { phase: "idle", rootId: null, startMs: 0 } as unknown as RealmTransitionState },
    domeRuntimeRef: { current: null as DomeRuntime | null },
    domeWorldSourceRef: { current: null as unknown },
    domeModelBuildRef: { current: null } as DomeFrameStageSources["domeModelBuildRef"],
    domeFitPendingRef: { current: false as boolean },
    domeFitDurationRef: { current: undefined as number | undefined },
    flatFitPendingRef: { current: false as boolean },
    domeFocusPendingRef: { current: null as { slug: string | null } | null },
    cameraRef: { current: camera },
    cameraTargetRef: { current: { tx: 0, ty: 0, tscale: 1 } as CameraTarget },
    dampingRef: { current: 0 },
    cameraAngularFreqRef: { current: null as number | null },
    userDrivenCameraRef: { current: false },
    overviewScaleRef: { current: 1 },
    overviewFitRef: { current: "spine" as "spine" | "full" },
    expandedParentsRef: { current: new Set<string>() as ReadonlySet<string> },
    clusteredIdsRef: { current: new Set<string>() as ReadonlySet<string> },
    pointerMachineRef: { current: { phase: "idle", downPoint: null, pressedNodeId: null } as PointerMachineState },
    reducedMotionRef: { current: reducedMotion },
    lastActiveMsRef: { current: 0 },
    viewportRef: { current: { width: 1400, height: 860, dpr: 1 } },
    beginCameraTween: vi.fn(),
    cameraTokens: (value: OntologyMapTokens) => value,
    domeFitTarget: (() => ({ tx: 0, ty: 0, tscale: 1 })) as DomeFrameStageSources["domeFitTarget"],
  } satisfies DomeFrameStageSources;
}

function pureCloud(world: TopologyWorld) {
  return buildDomeModel(
    world.nodes.map((n) => ({ id: n.id, kind: n.kind, x: n.x, y: n.y, parentId: n.parentId })),
    world.edges,
  );
}

let frame = 0;
const nextFrameMs = () => (frame += 1) * 16;

describe("dome frame stage: a Neural layout that is still relaxing", () => {
  beforeEach(() => {
    frame = 0;
    let clock = 0;
    vi.spyOn(performance, "now").mockImplementation(() => (clock += 0.25));
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns to the flat overview using the live panel insets, once, during teardown", () => {
    const world = neuralWorld();
    const sources = stageSources(true);
    const fitTokens = { ...tokens, cameraScaleMax: 2.6, cameraScaleMin: 0.01,
      cameraSmallGraphScaleMax: 1.3, overviewEntryRatio: 0.95,
      safeInsetLeft: 78, safeInsetRight: 120, safeInsetTop: 148, safeInsetBottom: 96 };
    const measured = { ...fitTokens, safeInsetLeft: 324, safeInsetRight: 24 };
    sources.cameraTokens = vi.fn(() => measured);
    const run = createDomeFrameStage(sources);
    run(nextFrameMs(), 1 / 60, fitTokens, world, 1400, 860);
    while (sources.domeModelBuildRef.current !== null) run(nextFrameMs(), 1 / 60, fitTokens, world, 1400, 860);
    sources.view3dRef.current = false;
    sources.flatFitPendingRef.current = true;
    sources.beginCameraTween.mockClear();
    run(nextFrameMs(), 1 / 60, fitTokens, world, 1400, 860);
    const bounds = overviewBoundsFor("spine", world, fitTokens, sources.expandedParentsRef.current, sources.clusteredIdsRef.current);
    expect(sources.cameraTargetRef.current).toEqual(computeOverviewCameraTarget(bounds, 1400, 860, measured, world.nodes.length));
    expect(sources.overviewScaleRef.current).toBe(computeOverviewFitScale(bounds, 1400, 860, measured, world.nodes.length));
    expect(sources.cameraTokens).toHaveBeenCalledTimes(1);
    expect(sources.beginCameraTween).toHaveBeenCalledTimes(1);
    run(nextFrameMs(), 1 / 60, fitTokens, world, 1400, 860);
    expect(sources.beginCameraTween).toHaveBeenCalledTimes(1);
  });

  it("draws its concepts on the first frame and settles on the layout the pure build computes", () => {
    const world = neuralWorld();
    const sources = stageSources();
    const run = createDomeFrameStage(sources);
    expect(run(nextFrameMs(), 1 / 60, tokens, world, 1400, 860)).toBe(true);
    const dome = sources.domeRuntimeRef.current;
    expect(dome?.model.coords.size).toBe(world.nodes.length);
    expect(sources.domeModelBuildRef.current).not.toBeNull();
    let settlingFrames = 0;
    while (sources.domeModelBuildRef.current !== null && settlingFrames < 1000) {
      expect(run(nextFrameMs(), 1 / 60, tokens, world, 1400, 860)).toBe(true);
      settlingFrames += 1;
    }
    expect(settlingFrames).toBeGreaterThan(1);
    expect(sources.domeRuntimeRef.current).toBe(dome);
    for (const [id, coord] of pureCloud(world).coords) expect(dome!.model.coords.get(id)).toEqual(coord);
  });

  it("settles the cloud into its rest pose and never turns it by itself", () => {
    const world = neuralWorld();
    const sources = stageSources();
    const run = createDomeFrameStage(sources);
    run(nextFrameMs(), 1 / 60, tokens, world, 1400, 860);
    const dome = sources.domeRuntimeRef.current!;
    dome.rampClock = DOME_ASSEMBLE_TOTAL_MS;
    dome.entryArmed = false;
    const yaw = dome.yaw;
    run(nextFrameMs(), 1 / 60, tokens, world, 1400, 860);
    expect(dome.settling).toBe(true);
    expect(dome.yaw).toBe(yaw);
    while (sources.domeModelBuildRef.current !== null) run(nextFrameMs(), 1 / 60, tokens, world, 1400, 860);
    for (let frame = 0; frame < 120; frame += 1) run(nextFrameMs(), 1 / 60, tokens, world, 1400, 860);
    expect(dome.yaw).toBe(yaw);
  });

  it("keeps the flat map under reduced motion until the layout is final, then shows it assembled", () => {
    const world = neuralWorld();
    const sources = stageSources(true);
    const run = createDomeFrameStage(sources);
    let heldFrames = 0;
    while (sources.domeRuntimeRef.current === null && heldFrames < 1000) {
      expect(run(nextFrameMs(), 1 / 60, tokens, world, 1400, 860)).toBe(true);
      heldFrames += 1;
    }
    expect(heldFrames).toBeGreaterThan(1);
    expect(sources.domeModelBuildRef.current).toBeNull();
    expect(sources.domeRuntimeRef.current!.rampClock).toBe(DOME_ASSEMBLE_TOTAL_MS);
    for (const [id, coord] of pureCloud(world).coords) expect(sources.domeRuntimeRef.current!.model.coords.get(id)).toEqual(coord);
  });

  it("morphs from the cloud on screen toward the new one when the concepts change mid-settle", () => {
    const sources = stageSources();
    const run = createDomeFrameStage(sources);
    run(nextFrameMs(), 1 / 60, tokens, neuralWorld(), 1400, 860);
    const shown = sources.domeRuntimeRef.current!.model;
    expect(run(nextFrameMs(), 1 / 60, tokens, neuralWorld(1), 1400, 860)).toBe(true);
    const dome = sources.domeRuntimeRef.current!;
    expect(dome.model).not.toBe(shown);
    expect(dome.morph?.fromCoords).toBe(shown.coords);
    expect(sources.domeModelBuildRef.current?.build.model).toBe(dome.model);
  });

  it("holds a fly-to while the layout settles and flies once it is final", () => {
    const world = neuralWorld();
    const sources = stageSources();
    const run = createDomeFrameStage(sources);
    run(nextFrameMs(), 1 / 60, tokens, world, 1400, 860);
    const dome = sources.domeRuntimeRef.current!;
    expect(dome.settling).toBe(true);
    dome.flyRequest = { slug: "c3" };
    run(nextFrameMs(), 1 / 60, tokens, world, 1400, 860);
    expect(dome.flyRequest).toEqual({ slug: "c3" });
    expect(dome.flight).toBeNull();
    while (sources.domeModelBuildRef.current !== null) run(nextFrameMs(), 1 / 60, tokens, world, 1400, 860);
    expect(dome.settling).toBe(false);
    expect(dome.flyRequest).toBeNull();
    expect(dome.flight?.slug).toBe("c3");
  });

  it("pauses the layout while 3D is off and resumes the same settle on return", () => {
    const world = neuralWorld();
    const sources = stageSources();
    const run = createDomeFrameStage(sources);
    run(nextFrameMs(), 1 / 60, tokens, world, 1400, 860);
    run(nextFrameMs(), 1 / 60, tokens, world, 1400, 860);
    const dome = sources.domeRuntimeRef.current!;
    const build = sources.domeModelBuildRef.current!.build;
    const held = new Map([...dome.model.coords].map(([id, coord]) => [id, { ...coord }]));
    sources.view3dRef.current = false;
    for (let frames = 0; frames < 200 && (frames < 5 || dome.rampClock > 0); frames += 1) {
      run(nextFrameMs(), 1 / 60, tokens, world, 1400, 860);
    }
    expect(dome.rampClock).toBe(0);
    expect(dome.model.coords).toEqual(held);
    expect(sources.domeModelBuildRef.current?.build).toBe(build);
    sources.view3dRef.current = true;
    while (sources.domeModelBuildRef.current !== null) {
      expect(sources.domeModelBuildRef.current.build).toBe(build);
      run(nextFrameMs(), 1 / 60, tokens, world, 1400, 860);
    }
    for (const [id, coord] of pureCloud(world).coords) expect(dome.model.coords.get(id)).toEqual(coord);
  });

  it("keeps its layout through a world rebuilt from the same concepts and relations", () => {
    const sources = stageSources();
    const run = createDomeFrameStage(sources);
    run(nextFrameMs(), 1 / 60, tokens, neuralWorld(), 1400, 860);
    const build = sources.domeModelBuildRef.current!.build;
    const rebuilt = neuralWorld();
    run(nextFrameMs(), 1 / 60, tokens, rebuilt, 1400, 860);
    expect(sources.domeModelBuildRef.current?.build).toBe(build);
    while (sources.domeModelBuildRef.current !== null) run(nextFrameMs(), 1 / 60, tokens, rebuilt, 1400, 860);
    const settled = sources.domeRuntimeRef.current!.model;
    const again = neuralWorld();
    run(nextFrameMs(), 1 / 60, tokens, again, 1400, 860);
    expect(sources.domeModelBuildRef.current).toBeNull();
    expect(sources.domeWorldSourceRef.current).toBe(again);
    expect(sources.domeRuntimeRef.current!.model).toBe(settled);
  });
});

describe("dome frame stage: a Neural click that opens the detail panel", () => {
  const REST = { tx: 0, ty: 0, tscale: 1 };
  const PANEL_FIT = { tx: 60, ty: 0, tscale: 0.8 };

  function settledNeural(panelRightPx = 0) {
    frame = 0;
    const world = neuralWorld();
    const sources = stageSources();
    const fit = vi.fn<DomeFrameStageSources["domeFitTarget"]>(() => ({ ...REST }));
    sources.domeFitTarget = fit;
    sources.cameraTokens = (value: OntologyMapTokens) => ({ ...value, safeInsetLeft: 0, safeInsetRight: panelRightPx, obstacleInsetLeft: 0, obstacleInsetRight: panelRightPx });
    const run = createDomeFrameStage(sources);
    run(nextFrameMs(), 1 / 60, tokens, world, 1400, 860);
    while (sources.domeModelBuildRef.current !== null) run(nextFrameMs(), 1 / 60, tokens, world, 1400, 860);
    const dome = sources.domeRuntimeRef.current!;
    dome.rampClock = DOME_ASSEMBLE_TOTAL_MS;
    dome.entryArmed = false;
    sources.domeFitPendingRef.current = true;
    const step = () => run(nextFrameMs(), 1 / 60, tokens, world, 1400, 860);
    step();
    fit.mockImplementation(() => ({ ...PANEL_FIT }));
    return { sources, dome, step, fit };
  }

  beforeEach(() => {
    let clock = 0;
    vi.spyOn(performance, "now").mockImplementation(() => (clock += 0.25));
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("refits the whole cloud into the free area at the rest fit and undoes exactly that on deselect", () => {
    const { sources, dome, step } = settledNeural();
    expect(sources.cameraTargetRef.current).toEqual(REST);
    dome.flyRequest = { slug: "c3", nudge: true };
    step();
    expect(sources.cameraTargetRef.current).toEqual(PANEL_FIT);
    dome.flyRequest = { slug: null, unnudge: true };
    step();
    expect(sources.cameraTargetRef.current).toEqual(REST);
  });

  it("closing the panel at the rest fit asks for the fit at the pose it was made for, however far the cloud was turned since", () => {
    const { sources, dome, step, fit } = settledNeural();
    const pose = { yaw: dome.yaw, pitch: dome.pitch };
    dome.flyRequest = { slug: "c3", nudge: true };
    step();
    dome.yaw += 1.2;
    dome.pitch += 0.1;
    const wider = { tx: 5, ty: 0, tscale: 1.1 };
    fit.mockImplementation(() => ({ ...wider }));
    dome.flyRequest = { slug: null, panelClosed: true };
    step();
    expect(fit.mock.lastCall!.slice(1, 3)).toEqual([pose.yaw, pose.pitch]);
    expect(sources.cameraTargetRef.current).toEqual(wider);
    expect(dome.restFit).toEqual({ ...wider, ...pose });
    dome.flyRequest = { slug: null, unnudge: true };
    step();
    expect(sources.cameraTargetRef.current, "a deselect after it has nothing left to undo").toEqual(wider);
  });

  it.each([
    ["nothing selected", false],
    ["a concept selected", true],
  ])("a resize at the rest fit with %s asks for the fit at the pose it was made for, however far the cloud was turned since", (_, selected) => {
    const { sources, dome, step, fit } = settledNeural();
    const pose = { yaw: dome.yaw, pitch: dome.pitch };
    if (selected) {
      dome.flyRequest = { slug: "c3", nudge: true };
      step();
      expect(dome.nudgeReturn).not.toBeNull();
    }
    dome.yaw += 1.2;
    dome.pitch += 0.1;
    const narrower = { tx: 5, ty: 0, tscale: 0.7 };
    fit.mockImplementation(() => ({ ...narrower }));
    if (selected) dome.flyRequest = { slug: "c3", nudge: true, resized: true };
    else sources.domeFocusPendingRef.current = { slug: null };
    step();
    expect(fit.mock.lastCall!.slice(1, 3)).toEqual([pose.yaw, pose.pitch]);
    expect(sources.cameraTargetRef.current).toEqual(narrower);
    expect(dome.restFit).toMatchObject(pose);
  });

  it("a click after a turn fits the cloud as it stands, and every later resize repeats that fit", () => {
    const { sources, dome, step, fit } = settledNeural(320);
    const rest = { ...dome.restFit! };
    dome.yaw += 1.2;
    const clicked = { yaw: dome.yaw, pitch: dome.pitch };
    dome.flyRequest = { slug: "c3", nudge: true };
    step();
    expect(fit.mock.lastCall!.slice(1, 3)).toEqual([clicked.yaw, clicked.pitch]);
    for (const tscale of [0.7, 0.6]) {
      dome.yaw += 0.9;
      fit.mockImplementation(() => ({ tx: 5, ty: 0, tscale }));
      dome.flyRequest = { slug: "c3", nudge: true, resized: true };
      step();
      expect(fit.mock.lastCall!.slice(1, 3)).toEqual([clicked.yaw, clicked.pitch]);
      expect(sources.cameraTargetRef.current.tscale).toBe(tscale);
    }
    expect(dome.restFit).toEqual(rest);
    dome.flyRequest = { slug: null, panelClosed: true };
    step();
    expect(fit.mock.lastCall!.slice(1, 3)).toEqual([rest.yaw, rest.pitch]);
  });

  it.each([
    ["right", 1],
    ["left", -1],
  ])("a resize that would hide the selected cell past the %s edge fits the cloud as it stands, and stays with that pose both ways", (_, side) => {
    const { sources, dome, step, fit } = settledNeural(320);
    dome.flyRequest = { slug: "c3", nudge: true };
    step();
    const clicked = dome.yaw;
    dome.yaw += 1.2;
    const turned = dome.yaw;
    const cell = projectDomeCoord(dome.model, dome.model.coords.get("c3")!, dome.yaw, dome.pitch);
    const free = side === 1 ? 1400 - 320 - 700 : -700;
    /** The fit for the clicked pose puts the cell this far inside the free area; any other pose centres it. */
    const resizeTo = (clearPx: number, tscale: number) => {
      fit.mockImplementation((_, yaw) => ({ tx: yaw === clicked ? cell.wx - (free - side * clearPx) / tscale : cell.wx, ty: 0, tscale }));
      dome.flyRequest = { slug: "c3", nudge: true, resized: true };
      step();
      return fit.mock.lastCall![1];
    };
    expect(resizeTo(13, 0.8), "just clear of the edge").toBe(clicked);
    expect(resizeTo(11, 0.7), "its disc over the edge").toBe(turned);
    expect(sources.cameraTargetRef.current).toEqual({ tx: cell.wx, ty: 0, tscale: 0.7 });
    dome.yaw += 0.05;
    expect(resizeTo(40, 0.75), "wider again").toBe(turned);
    expect(resizeTo(11, 0.7), "narrower again").toBe(turned);
  });

  it("closing the panel leaves a flown-to view alone, even one that stands on the fit", () => {
    const { sources, dome, step, fit } = settledNeural();
    dome.flight = { slug: "c3", returnYaw: dome.yaw, returnPitch: dome.pitch, returnCamera: { tx: 900, ty: 0, tscale: 2 } };
    const calls = fit.mock.calls.length;
    dome.flyRequest = { slug: null, panelClosed: true };
    step();
    expect(sources.cameraTargetRef.current).toEqual(REST);
    expect(fit.mock.calls.length).toBe(calls);
  });

  it("away from the rest fit, the whole cloud is framed at the pose it stands in", () => {
    const { sources, dome, step, fit } = settledNeural();
    sources.cameraTargetRef.current = { tx: 900, ty: 0, tscale: 2 };
    dome.yaw += 1.2;
    sources.domeFocusPendingRef.current = { slug: null };
    step();
    expect(fit.mock.lastCall!.slice(1, 3)).toEqual([dome.yaw, dome.pitch]);
    expect(dome.restFit).toEqual({ ...PANEL_FIT, yaw: dome.yaw, pitch: dome.pitch });
  });

  it("closing the panel never moves a zoomed or flown-to view, wherever a turn carried the selected cell", () => {
    const { sources, dome, step } = settledNeural(800);
    const zoomed = { tx: 900, ty: 0, tscale: 2 };
    sources.cameraTargetRef.current = { ...zoomed };
    dome.flyRequest = { slug: null, panelClosed: true };
    step();
    expect(sources.cameraTargetRef.current).toEqual(zoomed);
    dome.flyRequest = { slug: "c3" };
    step();
    const flown = { ...sources.cameraTargetRef.current };
    const yaw = (dome.yaw += 1.2);
    dome.poseTween = null;
    dome.flyRequest = { slug: null, panelClosed: true };
    step();
    expect(sources.cameraTargetRef.current).toEqual(flown);
    expect(dome.yaw).toBe(yaw);
    expect(dome.poseTween).toBeNull();
  });

  it("refits from the rest fit however far the cloud was turned, and returns to that fit on deselect", () => {
    const { sources, dome, step } = settledNeural();
    dome.yaw += 1.2;
    dome.pitch += 0.1;
    dome.flyRequest = { slug: "c3", nudge: true };
    step();
    expect(sources.cameraTargetRef.current).toEqual(PANEL_FIT);
    dome.yaw += 1.2;
    dome.flyRequest = { slug: null, unnudge: true };
    step();
    expect(sources.cameraTargetRef.current).toEqual(REST);
  });

  it("keeps a zoomed person's zoom and pose and slides only the selected cell out from under the panel", () => {
    const { sources, dome, step } = settledNeural(800);
    const at = projectDomeCoord(dome.model, dome.model.coords.get("c3")!, dome.yaw, dome.pitch);
    const zoomed = { tx: at.wx, ty: at.wy, tscale: 2 };
    sources.cameraTargetRef.current = { ...zoomed };
    const pose = { yaw: dome.yaw, pitch: dome.pitch };
    dome.flyRequest = { slug: "c3", nudge: true };
    step();
    const moved = sources.cameraTargetRef.current;
    expect(moved.tscale).toBe(2);
    expect(moved.ty).toBe(zoomed.ty);
    const screenX = (at.wx - moved.tx) * moved.tscale + 700;
    expect(screenX).toBeCloseTo(1400 - 800 - 64);
    expect({ yaw: dome.yaw, pitch: dome.pitch }).toEqual(pose);
    dome.flyRequest = { slug: null, unnudge: true };
    step();
    expect(sources.cameraTargetRef.current).toEqual(zoomed);
  });

  it("measures zoom growth from the rest fit through the panel's refit, so a cell keeps its size after deselect", () => {
    const { sources, dome, step } = settledNeural();
    const growthBase = () => ({ camera: sources.cameraTargetRef.current.tscale, rest: dome.restFit?.tscale });
    const before = growthBase();
    dome.flyRequest = { slug: "c3", nudge: true };
    step();
    expect(dome.restFit).toMatchObject(REST);
    dome.flyRequest = { slug: null, unnudge: true };
    step();
    expect(growthBase()).toEqual(before);
  });
});

