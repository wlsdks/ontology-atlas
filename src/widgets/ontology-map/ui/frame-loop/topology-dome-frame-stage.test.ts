import { beforeEach, describe, expect, it, vi } from "vitest";

import { askLayoutProgramSync } from "@/scripts/design/look/layout-program.mjs";
import { codedFailure } from "@/shared/lib/failures/failure-code";
import { layOutNeuralCloud } from "@/tests/helpers/neural-cloud";

import type { CameraAxes, CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import type { PointerMachineState } from "@/shared/lib/map-canvas/pointer/pointer-state-machine";
import { DOME_ASSEMBLE_TOTAL_MS } from "../../model/dome-view/frame";
import { neuralGraphOf } from "../../model/dome-view/neural/neural-graph";
import { leftDomeOf } from "../../model/dome-view/left-dome";
import type { DomeRuntime } from "../../model/dome-view/runtime";
import type { RealmTransitionState } from "../../model/realm/realm-transition";
import type { OntologyMapTokens } from "../../tokens/read-map-tokens";
import type { LeftCanvasView } from "../camera/left-view";
import type { OntologyMapEdge, OntologyMapNode } from "../OntologyMap";
import { createDomeFrameStage, type DomeFrameStageSources } from "./topology-dome-frame-stage";
import { buildTopologyWorld } from "../world/drained-world.fixture";
import type { TopologyWorld } from "../world/topology-world";
import { computeOverviewCameraTarget, computeOverviewFitScale } from "../camera/target/fit-targets";
import { overviewBoundsFor, type OverviewFit } from "../camera/topology-overview-fit";
import { projectDomeCoord } from "../../model/dome-view/camera/projection";

const requestOpenVaultLayout = vi.hoisted(() => vi.fn<(body: Uint8Array) => Promise<Uint8Array>>());
vi.mock("@/shared/lib/open-vault/tauri-open-vault", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/open-vault/tauri-open-vault")>()),
  requestOpenVaultLayout,
}));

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
  starCount: 2,
  radiusMagnitudeK: 0,
} as unknown as OntologyMapTokens;

function mapNode(id: string, kind: OntologyMapNode["kind"]): OntologyMapNode {
  return { id, kind, label: id, size: 1, x: 0, y: 0, isHub: false, ownerKey: null, recentlyUpdated: false, fullDegree: 0, descendantCount: 0 };
}

function mapEdge(source: string, target: string, kind: "contains" | "depends"): OntologyMapEdge {
  return { source, target, relationType: kind === "contains" ? "contains" : "depends_on", relationQuality: null, evidenceCount: 0, kind, declaredBySlug: null };
}

/** Each test's worlds are its own: the page keeps the newest cloud and would not ask again for an earlier test's. */
let fresh = 0;

/** `extra` adds that many elements, so two worlds differ in what the cloud is laid out from. */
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
  for (let e = 0; e < 120 + fresh + extra; e += 1) {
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
    domeWorldSourceRef: { current: null } as DomeFrameStageSources["domeWorldSourceRef"],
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
    overviewFitRef: { current: "spine" as OverviewFit },
    expandedParentsRef: { current: new Set<string>() as ReadonlySet<string> },
    clusteredIdsRef: { current: new Set<string>() as ReadonlySet<string> },
    pointerMachineRef: { current: { phase: "idle", downPoint: null, pressedNodeId: null } as PointerMachineState },
    reducedMotionRef: { current: reducedMotion },
    lastActiveMsRef: { current: 0 },
    viewportRef: { current: { width: 1400, height: 860, dpr: 1 } },
    beginCameraTween: vi.fn(),
    cameraTokens: (value: OntologyMapTokens) => value,
    domeFitTarget: (() => ({ tx: 0, ty: 0, tscale: 1 })) as DomeFrameStageSources["domeFitTarget"],
    onCloudFailureChange: vi.fn<DomeFrameStageSources["onCloudFailureChange"]>(),
    heldCamera: { target: () => null, neural: () => null, letGo: vi.fn(), left: () => null, forgetLeft: () => {} } as DomeFrameStageSources["heldCamera"],
  } satisfies DomeFrameStageSources;
}

/** Where the app's Rust code stands each of `world`'s concepts. */
function cloudOf(world: TopologyWorld) {
  return layOutNeuralCloud(world.nodes, world.edges.map(({ sourceId, targetId, relationType }) => ({ source: sourceId, target: targetId, relationType })));
}

/** Every request waits until the test answers it. */
function holdRequests() {
  const held: { answer: () => void; refuse: (code: string) => void }[] = [];
  requestOpenVaultLayout.mockImplementation((body) => new Promise((resolve, reject) => {
    const bytes = body.slice();
    held.push({ answer: () => resolve(askLayoutProgramSync(bytes)), refuse: (code) => reject(codedFailure(code)) });
  }));
  return held;
}

/** Lets a reply that is there reach the stage, as the time between two frames does. */
const betweenFrames = () => new Promise((resolve) => setTimeout(resolve, 0));

let frame = 0;
const nextFrameMs = () => (frame += 1) * 16;

beforeEach(() => {
  frame = 0;
  fresh += 10;
  requestOpenVaultLayout.mockReset();
  requestOpenVaultLayout.mockImplementation((body) => Promise.resolve(askLayoutProgramSync(body)));
});

describe("dome frame stage: a Neural cloud on its way from Rust", () => {
  /** One stage with a frame runner; `world` is the one drawn unless a frame names another. */
  function stage(world = neuralWorld(), reducedMotion = false) {
    const sources = stageSources(reducedMotion);
    const run = createDomeFrameStage(sources);
    const step = (drawn = world) => run(nextFrameMs(), 1 / 60, tokens, drawn, 1400, 860);
    const enter = async () => {
      step();
      await betweenFrames();
      step();
      return sources.domeRuntimeRef.current!;
    };
    return { world, sources, step, enter };
  }

  it("returns to the flat overview using the live panel insets, once, during teardown", async () => {
    const world = neuralWorld();
    const sources = stageSources(true);
    const fitTokens = { ...tokens, cameraScaleMax: 2.6, cameraScaleMin: 0.01,
      cameraSmallGraphScaleMax: 1.3, overviewEntryRatio: 0.95,
      safeInsetLeft: 78, safeInsetRight: 120, safeInsetTop: 148, safeInsetBottom: 96 };
    const measured = { ...fitTokens, safeInsetLeft: 324, safeInsetRight: 24 };
    sources.cameraTokens = vi.fn(() => measured);
    const run = createDomeFrameStage(sources);
    run(nextFrameMs(), 1 / 60, fitTokens, world, 1400, 860);
    await betweenFrames();
    run(nextFrameMs(), 1 / 60, fitTokens, world, 1400, 860);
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

  it.each([false, true])("keeps the flat map live until the cloud is there, then assembles it (reduced motion %s)", async (reducedMotion) => {
    const held = holdRequests();
    const { world, sources, step } = stage(neuralWorld(), reducedMotion);
    for (let frames = 0; frames < 5; frames += 1) expect(step(), "the flat map is drawn").toBe(true);
    expect(held).toHaveLength(1);
    expect(sources.domeRuntimeRef.current).toBeNull();
    expect(sources.beginCameraTween).not.toHaveBeenCalled();
    held[0]!.answer();
    await betweenFrames();
    expect(step()).toBe(true);
    const dome = sources.domeRuntimeRef.current!;
    const { coords, graph } = cloudOf(world);
    expect(dome.model.coords).toEqual(coords);
    expect(neuralGraphOf(world.edges)).toEqual(graph);
    expect(sources.domeModelBuildRef.current).toBeNull();
    expect(sources.beginCameraTween).toHaveBeenCalledTimes(1);
    expect(dome.rampClock).toBe(reducedMotion ? DOME_ASSEMBLE_TOTAL_MS : 1000 / 60);
  });

  /** A stage for a person coming back, who left a turned cloud with the camera on `camera`. */
  async function comingBack(camera: CameraTarget) {
    const world = neuralWorld();
    const dome = await stage(world).enter();
    const left: LeftCanvasView = {
      view: "neural", slug: null, overviewScale: 1, fitted: { width: 1400, height: 860, talk: 0, concepts: world.nodes.length }, camera, userDriven: true, selection: null, leash: null,
      dome: leftDomeOf(dome, { yaw: 2, pitch: 0.5 }),
    };
    const back = stage(world);
    const forgetLeft = vi.fn(() => void (back.sources.heldCamera.left = () => null));
    back.sources.heldCamera = { ...back.sources.heldCamera, left: () => left, forgetLeft };
    // The stage reads its sources once, so it is made again with the view that was left.
    const run = createDomeFrameStage(back.sources);
    return { ...back, left, forgetLeft, step: () => run(nextFrameMs(), 1 / 60, tokens, world, 1400, 860) };
  }

  it("shows a person coming back no flat map on the way: bare ground, then the assembled cloud under the camera they left", async () => {
    const { sources, step, left } = await comingBack({ tx: 40, ty: -30, tscale: 1.5 });
    expect(step(), "nothing is drawn while the cloud is asked for").toBe(false);
    await betweenFrames();
    expect(step()).toBe(true);
    const dome = sources.domeRuntimeRef.current!;
    expect(dome.rampClock).toBe(DOME_ASSEMBLE_TOTAL_MS);
    expect({ yaw: dome.yaw, pitch: dome.pitch }).toEqual({ yaw: 2, pitch: 0.5 });
    expect(sources.cameraTargetRef.current).toBe(left.camera);
    expect(sources.userDrivenCameraRef.current).toBe(true);
    expect(sources.beginCameraTween).not.toHaveBeenCalled();
  });

  it("gives a person coming back the flat map when Rust refuses the cloud", async () => {
    const { sources, step } = await comingBack({ tx: 40, ty: -30, tscale: 1.5 });
    // The page keeps the newest cloud; another folder's takes its place, so this one is asked for again.
    await stage(neuralWorld(5)).enter();
    const held = holdRequests();
    expect(step()).toBe(false);
    held[0]!.refuse("layout-failed");
    await betweenFrames();
    expect(step(), "the flat map is drawn and used").toBe(true);
    expect(sources.domeRuntimeRef.current).toBeNull();
    expect(sources.onCloudFailureChange).toHaveBeenLastCalledWith(expect.objectContaining({ code: "layout-failed" }));
  });

  it("fits the cloud as on a first arrival when the camera a person left would see none of it", async () => {
    const { sources, step, forgetLeft } = await comingBack({ tx: 1e6, ty: 0, tscale: 1 });
    step();
    await betweenFrames();
    step();
    expect(forgetLeft).toHaveBeenCalledTimes(1);
    expect(sources.domeRuntimeRef.current!.rampClock).toBeLessThan(DOME_ASSEMBLE_TOTAL_MS);
    expect(sources.beginCameraTween).toHaveBeenCalledTimes(1);
    expect(sources.userDrivenCameraRef.current).toBe(false);
  });

  it("settles the cloud into its rest pose and never turns it by itself", async () => {
    const { step, enter } = stage();
    const dome = await enter();
    dome.rampClock = DOME_ASSEMBLE_TOTAL_MS;
    dome.entryArmed = false;
    const { yaw } = dome;
    for (let frames = 0; frames < 120; frames += 1) step();
    expect(dome.yaw).toBe(yaw);
  });

  it("holds the drawn frame while a newer cloud is laid out, then morphs to it where the old one stood", async () => {
    const { sources, step, enter } = stage();
    const dome = await enter();
    const shown = dome.model;
    const camera = { ...sources.cameraTargetRef.current };
    const held = holdRequests();
    const next = neuralWorld(1);
    for (const node of next.nodes) node.x += 500;
    for (let frames = 0; frames < 3; frames += 1) expect(step(next), "nothing is redrawn").toBe(false);
    expect(dome.model).toBe(shown);
    expect(dome.settling).toBe(true);
    held[0]!.answer();
    await betweenFrames();
    expect(step(next)).toBe(true);
    expect(dome.settling).toBe(false);
    expect(dome.morph?.fromCoords).toBe(shown.coords);
    expect(dome.model).toMatchObject({ centerX: shown.centerX, centerY: shown.centerY, unit: shown.unit });
    expect(dome.model.coords).toEqual(cloudOf(next).coords);
    expect(sources.cameraTargetRef.current).toEqual(camera);
  });

  it("drops the cloud of a world a newer one replaced, and draws only the newer one's", async () => {
    const held = holdRequests();
    const { sources, step } = stage();
    step();
    const next = neuralWorld(2);
    step(next);
    expect(held).toHaveLength(2);
    held[0]!.answer();
    await betweenFrames();
    step(next);
    expect(sources.domeRuntimeRef.current).toBeNull();
    held[1]!.answer();
    await betweenFrames();
    step(next);
    expect(sources.domeRuntimeRef.current!.model.coords.size).toBe(next.nodes.length);
  });

  it("holds a fly-to until the newer cloud is drawn", async () => {
    const { step, enter } = stage();
    const dome = await enter();
    const held = holdRequests();
    const next = neuralWorld(1);
    dome.flyRequest = { slug: "c3" };
    step(next);
    expect(dome.flight).toBeNull();
    held[0]!.answer();
    await betweenFrames();
    step(next);
    expect(dome.flyRequest).toBeNull();
    expect(dome.flight?.slug).toBe("c3");
  });

  it("keeps a cloud answered while 3D is off and draws it at once on return", async () => {
    const held = holdRequests();
    const { sources, step } = stage();
    step();
    sources.view3dRef.current = false;
    step();
    held[0]!.answer();
    await betweenFrames();
    step();
    expect(sources.domeRuntimeRef.current).toBeNull();
    sources.view3dRef.current = true;
    expect(step()).toBe(true);
    expect(sources.domeRuntimeRef.current).not.toBeNull();
    expect(held).toHaveLength(1);
  });

  it("keeps its cloud through a world rebuilt from the same concepts and relations, pending or drawn", async () => {
    const held = holdRequests();
    const { sources, step } = stage();
    step();
    const rebuilt = neuralWorld();
    for (const node of rebuilt.nodes) node.x += 500;
    step(rebuilt);
    held[0]!.answer();
    await betweenFrames();
    step(rebuilt);
    const { model } = sources.domeRuntimeRef.current!;
    expect(model.centerX, "over the flat picture as it is now").toBeGreaterThan(400);
    const again = neuralWorld();
    step(again);
    expect(sources.domeWorldSourceRef.current).toBe(again);
    expect(sources.domeRuntimeRef.current!.model).toBe(model);
    expect(neuralGraphOf(again.edges)).toBe(neuralGraphOf(rebuilt.edges));
    expect(held).toHaveLength(1);
  });

  it("says so over the usable flat map when Rust gives no first cloud, and asks once more on Arrange again", async () => {
    const held = holdRequests();
    const { sources, step } = stage();
    step();
    held[0]!.refuse("cancelled");
    await betweenFrames();
    for (let frames = 0; frames < 5; frames += 1) expect(step()).toBe(true);
    expect(held, "not asked every frame").toHaveLength(1);
    expect(sources.domeRuntimeRef.current).toBeNull();
    expect(sources.onCloudFailureChange).toHaveBeenCalledTimes(1);
    const failure = sources.onCloudFailureChange.mock.lastCall![0]!;
    expect(failure.code).toBe("cancelled");
    failure.arrangeAgain();
    expect(sources.onCloudFailureChange).toHaveBeenLastCalledWith(null);
    step();
    step();
    expect(held).toHaveLength(2);
    held[1]!.answer();
    await betweenFrames();
    step();
    expect(sources.domeRuntimeRef.current).not.toBeNull();
    expect(sources.onCloudFailureChange).toHaveBeenCalledTimes(2);
  });

  it("keeps the cloud it has when Rust gives no newer one, says so, and asks for the newer one on Arrange again", async () => {
    const { sources, step, enter } = stage();
    const dome = await enter();
    const { model } = dome;
    const held = holdRequests();
    const next = neuralWorld(1);
    expect(step(next)).toBe(false);
    held[0]!.refuse("layout-failed");
    await betweenFrames();
    for (let frames = 0; frames < 5; frames += 1) expect(step(next)).toBe(true);
    expect(dome.model).toBe(model);
    expect(dome.settling, "a node can be dragged again").toBe(false);
    expect(held).toHaveLength(1);
    const failure = sources.onCloudFailureChange.mock.lastCall![0]!;
    expect(failure.code).toBe("layout-failed");
    failure.arrangeAgain();
    step(next);
    expect(held).toHaveLength(2);
    held[1]!.answer();
    await betweenFrames();
    step(next);
    expect(dome.model.coords.size).toBe(next.nodes.length);
    expect(sources.onCloudFailureChange).toHaveBeenLastCalledWith(null);
  });

  it("does not ask a refused cloud again for a world rebuilt from the same concepts, and does for another", async () => {
    const held = holdRequests();
    const { sources, step } = stage();
    step();
    held[0]!.refuse("cancelled");
    await betweenFrames();
    step();
    for (let rebuilt = 0; rebuilt < 3; rebuilt += 1) step(neuralWorld());
    expect(held).toHaveLength(1);
    expect(sources.onCloudFailureChange).toHaveBeenCalledTimes(1);
    step(neuralWorld(1));
    expect(held).toHaveLength(2);
  });

  it.each(["shown", "not shown yet"])("forgets a refused cloud when 3D is turned off, its failure %s, and asks again on return", async (when) => {
    const held = holdRequests();
    const { sources, step } = stage();
    step();
    if (when === "not shown yet") sources.view3dRef.current = false;
    held[0]!.refuse("cancelled");
    await betweenFrames();
    step();
    sources.view3dRef.current = false;
    step();
    expect(sources.onCloudFailureChange.mock.calls.map(([failure]) => failure?.code ?? null)).toEqual(when === "shown" ? ["cancelled", null] : []);
    sources.view3dRef.current = true;
    step();
    expect(held).toHaveLength(2);
  });
});

describe("dome frame stage: a Neural click that opens the detail panel", () => {
  const REST = { tx: 0, ty: 0, tscale: 1 };
  const PANEL_FIT = { tx: 60, ty: 0, tscale: 0.8 };

  async function settledNeural(panelRightPx = 0) {
    const world = neuralWorld();
    const sources = stageSources();
    const fit = vi.fn<DomeFrameStageSources["domeFitTarget"]>(() => ({ ...REST }));
    sources.domeFitTarget = fit;
    sources.cameraTokens = (value: OntologyMapTokens) => ({ ...value, safeInsetLeft: 0, safeInsetRight: panelRightPx, obstacleInsetLeft: 0, obstacleInsetRight: panelRightPx });
    const run = createDomeFrameStage(sources);
    run(nextFrameMs(), 1 / 60, tokens, world, 1400, 860);
    await betweenFrames();
    run(nextFrameMs(), 1 / 60, tokens, world, 1400, 860);
    const dome = sources.domeRuntimeRef.current!;
    dome.rampClock = DOME_ASSEMBLE_TOTAL_MS;
    dome.entryArmed = false;
    sources.domeFitPendingRef.current = true;
    const step = () => run(nextFrameMs(), 1 / 60, tokens, world, 1400, 860);
    step();
    fit.mockImplementation(() => ({ ...PANEL_FIT }));
    return { sources, dome, step, fit };
  }


  it("refits the whole cloud into the free area at the rest fit and undoes exactly that on deselect", async () => {
    const { sources, dome, step } = await settledNeural();
    expect(sources.cameraTargetRef.current).toEqual(REST);
    dome.flyRequest = { slug: "c3", nudge: true };
    step();
    expect(sources.cameraTargetRef.current).toEqual(PANEL_FIT);
    dome.flyRequest = { slug: null, unnudge: true };
    step();
    expect(sources.cameraTargetRef.current).toEqual(REST);
  });

  it("closing the panel at the rest fit asks for the fit at the pose it was made for, however far the cloud was turned since", async () => {
    const { sources, dome, step, fit } = await settledNeural();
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
  ])("a resize at the rest fit with %s asks for the fit at the pose it was made for, however far the cloud was turned since", async (_, selected) => {
    const { sources, dome, step, fit } = await settledNeural();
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

  it("a click after a turn fits the cloud as it stands, and every later resize repeats that fit", async () => {
    const { sources, dome, step, fit } = await settledNeural(320);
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
  ])("a resize that would hide the selected cell past the %s edge fits the cloud as it stands, and stays with that pose both ways", async (_, side) => {
    const { sources, dome, step, fit } = await settledNeural(320);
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

  it("closing the panel leaves a flown-to view alone, even one that stands on the fit", async () => {
    const { sources, dome, step, fit } = await settledNeural();
    dome.flight = { slug: "c3", returnYaw: dome.yaw, returnPitch: dome.pitch, returnCamera: { tx: 900, ty: 0, tscale: 2 } };
    const calls = fit.mock.calls.length;
    dome.flyRequest = { slug: null, panelClosed: true };
    step();
    expect(sources.cameraTargetRef.current).toEqual(REST);
    expect(fit.mock.calls.length).toBe(calls);
  });

  it("away from the rest fit, the whole cloud is framed at the pose it stands in", async () => {
    const { sources, dome, step, fit } = await settledNeural();
    sources.cameraTargetRef.current = { tx: 900, ty: 0, tscale: 2 };
    dome.yaw += 1.2;
    sources.domeFocusPendingRef.current = { slug: null };
    step();
    expect(fit.mock.lastCall!.slice(1, 3)).toEqual([dome.yaw, dome.pitch]);
    expect(dome.restFit).toEqual({ ...PANEL_FIT, yaw: dome.yaw, pitch: dome.pitch });
  });

  it("closing the panel never moves a zoomed or flown-to view, wherever a turn carried the selected cell", async () => {
    const { sources, dome, step } = await settledNeural(800);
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

  it("refits from the rest fit however far the cloud was turned, and returns to that fit on deselect", async () => {
    const { sources, dome, step } = await settledNeural();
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

  it("keeps a zoomed person's zoom and pose and slides only the selected cell out from under the panel", async () => {
    const { sources, dome, step } = await settledNeural(800);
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

  it("measures zoom growth from the rest fit through the panel's refit, so a cell keeps its size after deselect", async () => {
    const { sources, dome, step } = await settledNeural();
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

