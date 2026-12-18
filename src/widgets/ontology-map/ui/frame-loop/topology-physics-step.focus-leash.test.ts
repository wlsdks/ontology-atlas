import { describe, expect, it, vi } from "vitest";

vi.mock("../../render/edge-fireflies", async () => {
  const actual = await vi.importActual<typeof import("../../render/edge-fireflies")>("../../render/edge-fireflies");
  return { ...actual, updateParticles: vi.fn() };
});

import { stepTopologyPhysics, type PhysicsStepInput } from "./topology-physics-step";
import type { OntologyMapTokens } from "../../tokens/read-map-tokens";

/**
 * The focus leash is a box the camera is pulled back into; `focusLeashPx` widens it and the token
 * stays its floor.
 */
const tokens = {
  edgePulseSpeed: 0,
  edgePulseSpeedEgo: 0,
  emphasisRiseTau: 0.1,
  emphasisDecayTau: 0.2,
  focusDimTau: 0.2,
  egoRevealRiseTau: 0.1,
  egoRevealDecayTau: 0.2,
  cameraDampingDefault: 1,
  cameraScaleMin: 0.2,
  cameraScaleMax: 4,
  cameraFocusPanMargin: 180,
  // Without the zoom ratios the scale clamp yields NaN and the leash's zoom gate reads false from the second step.
  cameraMinZoomRatio: 0.5,
  cameraMaxZoomRatio: 3.2,
  overviewEntryRatio: 0.95,
  breatheAmplitude: 0,
  breatheFreqRad: 1,
  rippleStaggerMs: 30,
  rippleStaggerMaxMs: 300,
  nodeHomeSpringAngFreq: 7.5,
  dragTug1Hop: 0.22,
  dragTug2Hop: 0.07,
  dragTugRadius: 400,
} as unknown as OntologyMapTokens;

function input(cameraX: number, overrides: Partial<PhysicsStepInput> = {}): PhysicsStepInput {
  const bounds = { minX: -2000, minY: -2000, maxX: 2000, maxY: 2000 };
  const nodeById = new Map([["f", { id: "f", x: 0, y: 0, vx: 0, vy: 0, kind: "capability", slug: "f" }]]);
  const world = {
    nodes: [...nodeById.values()],
    nodeById,
    edges: [],
    edgeIndexByNode: new Map(),
    neighborMap: new Map([["f", new Set<string>()]]),
    childrenByParent: new Map(),
    clusterMetaByParent: new Map(),
    brightStarIds: new Set(),
    bounds,
    spineBounds: bounds,
  } as unknown as PhysicsStepInput["world"];
  return {
    world,
    // Zoomed in past the overview scale, so the focus leash applies.
    camera: { x: { value: cameraX, velocity: 0 }, y: { value: 0, velocity: 0 }, scale: { value: 1, velocity: 0 } },
    target: { tx: cameraX, ty: 0, tscale: 1 },
    damping: 1,
    overviewScale: 0.5,
    tokens,
    cameraAngularFrequency: 10,
    dt: 1 / 60,
    now: 1000,
    focusedNodeId: "f",
    pairFocusActive: false,
    hoveredNodeId: null,
    panelEmphasisNodeId: null,
    isDragging: false,
    reducedMotion: false,
    freezeCamera: false,
    ambientFactor: 1,
    emphasisById: new Map(),
    rippleStartById: new Map(),
    egoRevealById: new Map(),
    focusRampById: new Map(),
    appearById: new Map(),
    ...overrides,
  } as PhysicsStepInput;
}

describe("stepTopologyPhysics — the focus leash is sized to the screen", () => {
  it("without a screen leash the token alone holds: 400 units out is pulled back", () => {
    const { camera } = stepTopologyPhysics(input(400));
    expect(camera.x.value).toBeLessThan(400);
  });

  it("with a 412 px leash at scale 1, 400 units out is inside the box and stays", () => {
    const { camera } = stepTopologyPhysics(input(400, { focusLeashPx: { x: 412, y: 283 } }));
    expect(camera.x.value).toBeCloseTo(400, 6);
  });

  it("the same leash on the other axis is its own number: 400 units up is pulled back", () => {
    const base = input(0, { focusLeashPx: { x: 412, y: 283 } });
    const { camera } = stepTopologyPhysics({
      ...base,
      camera: { x: { value: 0, velocity: 0 }, y: { value: 400, velocity: 0 }, scale: { value: 1, velocity: 0 } },
      target: { tx: 0, ty: 400, tscale: 1 },
    });
    expect(camera.y.value).toBeLessThan(400);
  });

  it("a target past the leash is held at the leash: the camera comes to rest there instead of fighting the clamp", () => {
    // The token floor is 180 units; the target stands 400 out, as after a wheel zoom anchored away from the node.
    let step = input(400);
    for (let frame = 0; frame < 240; frame += 1) step = { ...step, camera: stepTopologyPhysics(step).camera };
    const before = step.camera.x.value;
    const after = stepTopologyPhysics(step).camera.x.value;
    expect(before, "rests at the leash").toBeCloseTo(180, 1);
    expect(Math.abs(after - before), "still").toBeLessThan(1e-3);
  });

  it("the leash follows the live scale: at 2× the same 412 px is 206 units, so 400 out is pulled back", () => {
    const base = input(400, { focusLeashPx: { x: 412, y: 283 } });
    const { camera } = stepTopologyPhysics({
      ...base,
      camera: { x: { value: 400, velocity: 0 }, y: { value: 0, velocity: 0 }, scale: { value: 2, velocity: 0 } },
      target: { tx: 400, ty: 0, tscale: 2 },
    });
    expect(camera.x.value).toBeLessThan(400);
  });
});

describe("stepTopologyPhysics — in 3D a target is leashed when the hand lets go or the canvas changes size", () => {
  /** The cloud turned, so the focused node is drawn far from a camera that kept its place. */
  const carriedOff = { focusBoundsOverride: { minX: 700, maxX: 1100, minY: -200, maxY: 200 } };
  const rest = (step: PhysicsStepInput): number => {
    let next = step;
    for (let frame = 0; frame < 240; frame += 1) {
      const after = stepTopologyPhysics(next);
      next = { ...next, camera: after.camera, target: after.target, restingTarget: after.target };
    }
    return next.camera.x.value;
  };

  it.each([
    ["a hand put it there", true, false],
    ["a fit put it there", false, false],
    ["a fit put it there, under reduced motion", false, true],
  ])("a turn that carries the focused node off leaves the camera still when %s", (_, userDrivenCamera, reducedMotion) => {
    const resting = { tx: 0, ty: 0, tscale: 1 };
    let step = input(0, { ...carriedOff, target: resting, restingTarget: resting, userDrivenCamera, reducedMotion });
    for (let frame = 0; frame < 60; frame += 1) {
      const after = stepTopologyPhysics(step);
      expect(after.camera.x.value, `frame ${frame}`).toBe(0);
      expect(after.target).toBe(resting);
      step = { ...step, camera: after.camera, target: after.target, restingTarget: after.target };
    }
  });

  it("a target a fit sets outside the leash is where the camera comes to rest", () => {
    const fit = { tx: -500, ty: 0, tscale: 1 };
    expect(rest(input(0, { ...carriedOff, target: fit, restingTarget: { tx: 0, ty: 0, tscale: 1 }, userDrivenCamera: false }))).toBeCloseTo(-500, 1);
  });

  it("a pan past the leash springs back to it once let go", () => {
    expect(rest(input(400, { focusLeashPx: { x: 200, y: 200 }, restingTarget: { tx: 0, ty: 0, tscale: 1 }, userDrivenCamera: true }))).toBeCloseTo(200, 1);
  });

  it("a canvas that changed size leashes again a target a hand set, and leaves a fit's alone", () => {
    const target = { tx: 0, ty: 0, tscale: 1 };
    const resized = { ...carriedOff, target, restingTarget: null };
    expect(rest(input(0, { ...resized, userDrivenCamera: true }))).toBeCloseTo(700, 1);
    expect(rest(input(0, { ...resized, userDrivenCamera: false }))).toBe(0);
  });

  it("the first frame at a new canvas size already draws the camera inside its box, at rest there", () => {
    const { camera } = stepTopologyPhysics(input(0, { ...carriedOff, restingTarget: null, canvasResized: true, userDrivenCamera: true }));
    expect(camera.x).toEqual({ value: 700, velocity: 0 });
  });

  it("a new canvas size leaves a camera gliding inside its box to its own pace", () => {
    const gliding = input(0, { focusLeashPx: { x: 200, y: 200 }, target: { tx: 150, ty: 0, tscale: 1 }, restingTarget: null, userDrivenCamera: true });
    const { camera } = stepTopologyPhysics({ ...gliding, canvasResized: true });
    expect(camera).toEqual(stepTopologyPhysics(gliding).camera);
    expect(camera.x.value).toBeLessThan(75);
  });

  it("a pan let go past the leash springs back, also when the canvas changed size under the hand", () => {
    const released = input(400, { focusLeashPx: { x: 200, y: 200 }, userDrivenCamera: true });
    const ordinary = stepTopologyPhysics({ ...released, restingTarget: { tx: 0, ty: 0, tscale: 1 } }).camera.x.value;
    expect(ordinary).toBeGreaterThan(300);
    expect(stepTopologyPhysics({ ...released, restingTarget: null }).camera.x.value).toBe(ordinary);
  });
});
