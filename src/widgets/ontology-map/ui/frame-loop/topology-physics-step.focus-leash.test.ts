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

describe("stepTopologyPhysics — in 3D a target is leashed when the hand lets go of it", () => {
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
});

describe("stepTopologyPhysics — in 3D a canvas that changed size keeps a concept in view", () => {
  const target = { tx: 0, ty: 0, tscale: 1 };
  /** The camera stands at 0,0 on a 1000 by 800 canvas, so a concept 900 right and 700 down needs a move of 520 and 420. */
  const blank = { width: 1000, height: 800, places: [{ x: 900, y: 700 }] };
  const handSet = input(0, { target, restingTarget: target, userDrivenCamera: true });

  it("with none on the canvas, the first frame already draws one the edge pad inside it on both axes, at rest there", () => {
    const { camera, target: held } = stepTopologyPhysics({ ...handSet, resizedCanvas: blank });
    expect(camera.x).toEqual({ value: 520, velocity: 0 });
    expect(camera.y).toEqual({ value: 420, velocity: 0 });
    expect(held).toEqual({ tx: 520, ty: 420, tscale: 1 });
  });

  it("with one on the canvas, nothing moves, however far the cloud and the focused concept stand", () => {
    const places = [...blank.places, { x: -499, y: 399 }];
    const { camera, target: held } = stepTopologyPhysics({ ...handSet, focusBoundsOverride: { minX: 700, maxX: 1100, minY: -200, maxY: 200 }, resizedCanvas: { ...blank, places } });
    expect(camera).toEqual(handSet.camera);
    expect(held).toBe(target);
  });

  it.each([
    ["a fit, which the viewport fits again", { userDrivenCamera: false }],
    ["a camera a tween draws", { freezeCamera: true }],
    ["a map in the hand", { isDragging: true }],
  ])("leaves %s where it stands", (_, held) => {
    const step = stepTopologyPhysics({ ...handSet, ...held, resizedCanvas: blank });
    expect(step.camera).toEqual(handSet.camera);
    expect(step.target).toMatchObject(target);
  });

  it("leaves a camera gliding to a place that shows a concept to its own pace", () => {
    const gliding = { ...handSet, target: { tx: 150, ty: 0, tscale: 1 } };
    const { camera } = stepTopologyPhysics({ ...gliding, restingTarget: gliding.target, resizedCanvas: { ...blank, places: [{ x: 0, y: 0 }] } });
    expect(camera).toEqual(stepTopologyPhysics({ ...gliding, restingTarget: gliding.target }).camera);
    expect(camera.x.value).toBeLessThan(75);
  });

  it("a pan let go after the canvas changed size under the hand springs, and never jumps, to a place that shows a concept", () => {
    const released = input(0, { target: { tx: -300, ty: 0, tscale: 1 }, restingTarget: target, userDrivenCamera: true, resizedCanvas: { ...blank, places: [{ x: 600, y: 0 }] } });
    const { camera, target: held } = stepTopologyPhysics(released);
    expect(held.tx).toBe(220);
    expect(camera.x.value).toBeGreaterThan(0);
    expect(camera.x.value).toBeLessThan(110);
  });
});
