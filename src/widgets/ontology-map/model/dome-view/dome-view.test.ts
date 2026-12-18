import { describe, expect, it } from "vitest";

import type { CameraAxes } from "@/shared/lib/map-canvas/camera/camera";
import { worldToScreen } from "../../ui/camera/topology-camera-math";
import { findCouplingGroups } from "./coupling/coupling-groups";
import { DOME_PLANE } from "./dome-seed";
import { CLOUD_ITERATIONS } from "./coupling/coupling-cloud";
import {
  DOME_ASSEMBLE_TOTAL_MS,
  chargeTierLag,
  commitDomeEntrySweep,
  DOME_ENTRY_SWEEP_MS,
  DOME_POSE_LAG_SCALE,
  DOME_TIER_LAG,
  domeTierRamp,
  domeTierProgress,
  setDomeFolding,
  updateDomeFrame,
} from "./frame";
import {
  DOME_EDGE_DEVICE_WIDTH_FLOOR,
  domeEdgeMinWidthPx,
  DOME_NODE_PX,
  DOME_HALO_MAX_PX,
  DOME_DETAIL_FADE_END,
  DOME_DETAIL_FADE_START,
  domeEdgeFogAlpha,
  domeEdgeWidthFactor,
  domeDetailFactor,
  domeFogAlpha,
  domeHaloPx,
  domeLineWidthFactor,
} from "./ink";
import { beginDomeModelBuild } from "./model-build";
import { buildDomeModel } from "./dome-model.fixture";
import {
  clampDomePitch,
  decayOrbitVelocity,
  DOME_PITCH_DEFAULT,
  DOME_PITCH_MAX,
  DOME_PITCH_MIN,
  domeFocusYaw,
  domeFacingYaws,
  ORBIT_DECAY_TRAVEL_MS,
  ORBIT_SNAP_ARRIVE_RAD,
  ORBIT_SNAP_TAU_MAX_MS,
  ORBIT_SNAP_TAU_MIN_MS,
  ORBIT_SNAP_WINDOW_RAD,
  orbitSnapTauMs,
  projectOrbitLanding,
  clampOrbitReleaseVelocity,
  ORBIT_COAST_MAX_RAD,
  snapOrbitLanding,
  domeNearestYawTurn,
  resistDomePitch,
  stepDomeDragSpring,
} from "./camera/orbit";
import {
  DOME_FOCAL,
  domeEgoWorldBounds,
  DOME_FIT_RADIUS,
  DOME_GRIP_MARGIN,
  isInsideDomeGrip,
  domeReachesRect,
  domeWorldBounds,
  projectDomeCoord,
  solveDomePlanePoint,
} from "./camera/projection";
import {
  createDomeRuntime,
  beginDomeMorph,
  restDomeAtFit,
  settleDomeRuntimeOffscreen,
  type DomeRuntime,
} from "./runtime";
import { type DomeInputNode, type DomeViewKind } from "./dome-shapes";

const cam = (x: number, y: number, scale: number): CameraAxes => ({
  x: { value: x, velocity: 0 },
  y: { value: y, velocity: 0 },
  scale: { value: scale, velocity: 0 },
});

const KINDS: readonly DomeViewKind[] = ["project", "domain", "capability", "element"];

const NODES: readonly DomeInputNode[] = [
  { id: "atlas", kind: "project", x: 10, y: -20, parentId: null },
  { id: "dom-a", kind: "domain", x: -300, y: 40, parentId: "atlas" },
  { id: "dom-b", kind: "domain", x: 320, y: -60, parentId: "atlas" },
  { id: "cap-a1", kind: "capability", x: -420, y: 180, parentId: "dom-a" },
  { id: "cap-a2", kind: "capability", x: -380, y: -220, parentId: "dom-a" },
  { id: "cap-b1", kind: "capability", x: 460, y: 120, parentId: "dom-b" },
  { id: "el-1", kind: "element", x: -520, y: 260, parentId: "cap-a1" },
  { id: "el-2", kind: "element", x: 540, y: 200, parentId: "cap-b1" },
  { id: "el-orphan", kind: "element", x: 80, y: 420, parentId: null },
];

describe("dome-view heights and angles carry type facts", () => {
  it("lowers the seed plane for deeper kinds: project at the apex, element at the floor", () => {
    expect(DOME_PLANE.project.y).toBeGreaterThan(DOME_PLANE.domain.y);
    expect(DOME_PLANE.domain.y).toBeGreaterThan(DOME_PLANE.capability.y);
    expect(DOME_PLANE.capability.y).toBeGreaterThan(DOME_PLANE.element.y);
    expect(DOME_PLANE.project.r).toBe(0);
    expect(DOME_PLANE.domain.r).toBeLessThan(DOME_PLANE.capability.r);
    expect(DOME_PLANE.capability.r).toBeLessThan(DOME_PLANE.element.r);
  });

  it("depth fog is the hero ramp: 1.0 near, 0.09 far, decreasing monotonically", () => {
    expect(domeFogAlpha(0)).toBeCloseTo(1, 12);
    expect(domeFogAlpha(1)).toBeCloseTo(0.09, 12);
    expect(domeFogAlpha(0.5)).toBeLessThan(domeFogAlpha(0.25));
    expect(domeLineWidthFactor(0)).toBeCloseTo(0.9, 12);
    expect(domeLineWidthFactor(1)).toBeCloseTo(0.35, 12);
  });

  it("lays out deterministically, taking angles from the containment parent", () => {
    const a = buildDomeModel(NODES);
    const b = buildDomeModel(NODES);
    for (const [id, coord] of a.coords) {
      expect(b.coords.get(id)).toEqual(coord);
    }
    expect(a.coords.get("atlas")).toEqual({ px: 0, py: DOME_PLANE.project.y, pz: 0 });
    // Children of one parent are angularly closer to it than to the other parent's children.
    const angleOf = (id: string) => {
      const c = a.coords.get(id)!;
      return Math.atan2(c.pz, c.px);
    };
    const angDist = (x: number, y: number) => {
      const d = Math.abs(x - y) % (Math.PI * 2);
      return d > Math.PI ? Math.PI * 2 - d : d;
    };
    expect(angDist(angleOf("cap-a1"), angleOf("dom-a"))).toBeLessThan(angDist(angleOf("cap-a1"), angleOf("dom-b")));
    expect(angDist(angleOf("el-2"), angleOf("cap-b1"))).toBeLessThan(angDist(angleOf("el-2"), angleOf("cap-a1")));
    for (const n of NODES) {
      expect(a.coords.get(n.id)!.py).toBe(DOME_PLANE[n.kind].y);
    }
  });
});

describe("dome-view frame map equals worldToScreen, one source for draw and hit", () => {
  it("worldToScreen(w + off) passes through the dome projection at ramp 1", () => {
    const model = buildDomeModel(NODES);
    const runtime = createDomeRuntime(model);
    runtime.rampClock = DOME_ASSEMBLE_TOTAL_MS;
    runtime.yaw = 1.234;
    runtime.pitch = 0.4;
    /*
     * The frame map equals the projection of the drawn pose; with the entry sweep live the
     * drawn and raw poses differ by design (a separate test pins `drawYaw`/`drawPitch`).
     */
    runtime.entryArmed = false;
    const BASE_R = 10;
    const CAM_SCALE = 0.85;
    updateDomeFrame(runtime, NODES as unknown as Array<{ id: string; kind: DomeViewKind; x: number; y: number }>, () => BASE_R, 0, CAM_SCALE);
    const camera = cam(37.5, -18.25, CAM_SCALE);
    for (const n of NODES) {
      const off = runtime.frame.get(n.id)!;
      const direct = projectDomeCoord(model, model.coords.get(n.id)!, runtime.yaw, runtime.pitch);
      const via = worldToScreen(camera, 1512, 900, n.x + off.dx, n.y + off.dy);
      const want = worldToScreen(camera, 1512, 900, direct.wx, direct.wy);
      expect(via.x).toBeCloseTo(want.x, 9);
      expect(via.y).toBeCloseTo(want.y, 9);
      // The drawn radius is `DOME_NODE_PX[kind] × perspective` screen pixels at any zoom, so
      // fitting the cloud bigger buys spacing, not ink.
      expect(off.s * BASE_R * CAM_SCALE).toBeCloseTo(DOME_NODE_PX[n.kind] * direct.s, 9);
      expect(off.a).toBe(1);
      expect(off.u).toBeGreaterThanOrEqual(0);
      expect(off.u).toBeLessThanOrEqual(1);
    }
  });

  it("gives offset 0 and scale 1 at ramp 0, the same as 2D", () => {
    const model = buildDomeModel(NODES);
    const runtime = createDomeRuntime(model);
    runtime.rampClock = 0;
    updateDomeFrame(runtime, NODES as unknown as Array<{ id: string; kind: DomeViewKind; x: number; y: number }>, () => 10);
    for (const n of NODES) {
      const off = runtime.frame.get(n.id)!;
      expect(off.dx).toBe(0);
      expect(off.dy).toBe(0);
      expect(off.s).toBe(1);
    }
  });

  it("staggers the assembly: project stands first and element last", () => {
    expect(domeTierRamp(0, "project")).toBe(0);
    expect(domeTierRamp(300, "project")).toBeGreaterThan(domeTierRamp(300, "domain"));
    expect(domeTierRamp(500, "domain")).toBeGreaterThan(domeTierRamp(500, "capability"));
    expect(domeTierRamp(700, "capability")).toBeGreaterThan(domeTierRamp(700, "element"));
    for (const kind of KINDS) {
      expect(domeTierRamp(DOME_ASSEMBLE_TOTAL_MS, kind)).toBe(1);
    }
  });

  it("folds a tier fastest where it starts, so no plane spends its last frames plunging", () => {
    const full = { from: 1, fromT: 1 };
    const fold = (t: number) => domeTierRamp(380 + 520 * t, "capability", true, full);
    expect(fold(1)).toBe(1);
    expect(fold(0)).toBe(0);
    expect(1 - fold(0.5)).toBeGreaterThan(0.8);
    expect(fold(0.1) - fold(0)).toBeLessThan(0.01);
  });

  it("keeps every tier's value when the clock changes direction mid-way", () => {
    const runtime = createDomeRuntime(buildDomeModel(NODES));
    runtime.rampClock = 700;
    for (const kind of KINDS) runtime.kindRamp[kind] = domeTierRamp(700, kind);
    const assembled = { ...runtime.kindRamp };
    setDomeFolding(runtime, true);
    for (const kind of KINDS) {
      expect(domeTierRamp(700, kind, true, runtime.rampAnchor[kind])).toBeCloseTo(assembled[kind], 10);
    }
    runtime.rampClock = 500;
    for (const kind of KINDS) runtime.kindRamp[kind] = domeTierRamp(500, kind, true, runtime.rampAnchor[kind]);
    const folded = { ...runtime.kindRamp };
    setDomeFolding(runtime, false);
    for (const kind of KINDS) {
      expect(domeTierRamp(500, kind, false, runtime.rampAnchor[kind])).toBeCloseTo(folded[kind], 10);
      expect(runtime.rampAnchor[kind].fromT).toBe(domeTierProgress(500, kind));
    }
    for (const kind of KINDS) expect(domeTierRamp(DOME_ASSEMBLE_TOTAL_MS, kind, false, runtime.rampAnchor[kind])).toBe(1);
  });
});

describe("dome-view in-plane unprojection, the coordinate contract of 3D node drag", () => {
  it("solve(project(p)) returns the in-plane coordinate", () => {
    const model = buildDomeModel(NODES);
    for (const [yaw, pitch] of [
      [0.55, DOME_PITCH_DEFAULT],
      [2.1, 0.2],
      [-1.3, 0.6],
    ] as const) {
      for (const id of ["dom-a", "cap-b1", "el-1"]) {
        const coord = model.coords.get(id)!;
        const p = projectDomeCoord(model, coord, yaw, pitch);
        const solved = solveDomePlanePoint(model, coord.py, p.wx, p.wy, yaw, pitch);
        expect(solved).not.toBeNull();
        expect(solved!.px).toBeCloseTo(coord.px, 6);
        expect(solved!.pz).toBeCloseTo(coord.pz, 6);
      }
    }
  });

  it("solve(project(p)) returns the in-plane coordinate from below (negative pitch)", () => {
    // From below the denominator's sign flips negative, so the viewpoint decides the expected
    // sign (`solveDomePlanePoint`) instead of an unconditional positive floor.
    const model = buildDomeModel(NODES);
    for (const [yaw, pitch] of [
      [0.55, -DOME_PITCH_DEFAULT],
      [2.1, -0.9],
      [-1.3, DOME_PITCH_MIN + 0.05],
    ] as const) {
      for (const id of ["dom-a", "cap-b1", "el-1"]) {
        const coord = model.coords.get(id)!;
        const p = projectDomeCoord(model, coord, yaw, pitch);
        const solved = solveDomePlanePoint(model, coord.py, p.wx, p.wy, yaw, pitch);
        expect(solved).not.toBeNull();
        expect(solved!.px).toBeCloseTo(coord.px, 6);
        expect(solved!.pz).toBeCloseTo(coord.pz, 6);
      }
    }
  });

  it("caps the radius: a throw off screen keeps its direction within 1.5x the floor ring", () => {
    const model = buildDomeModel(NODES);
    const solved = solveDomePlanePoint(model, DOME_PLANE.element.y, model.centerX + model.unit * 5000, model.centerY, 0.55, DOME_PITCH_DEFAULT);
    expect(solved).not.toBeNull();
    expect(Math.hypot(solved!.px, solved!.pz)).toBeLessThanOrEqual(DOME_PLANE.element.r * 1.5 + 1e-9);
  });

  it("yields a finite point within the radius cap, without freezing, when the pointer crosses the plane horizon", () => {
    // At low pitch dragging upward takes the denominator through 0; returning null freezes
    // the node and a solution behind the camera flings it. A full-height sweep must stay
    // non-null, finite and inside the radius cap.
    const model = buildDomeModel(NODES);
    for (const pitch of [DOME_PITCH_MIN, DOME_PITCH_DEFAULT, DOME_PITCH_MAX]) {
      for (const planeY of [DOME_PLANE.project.y, DOME_PLANE.domain.y, DOME_PLANE.element.y]) {
        for (let wy = -3000; wy <= 3000; wy += 60) {
          const solved = solveDomePlanePoint(model, planeY, model.centerX + 50, model.centerY + wy, 0.55, pitch);
          expect(solved, `pitch=${pitch} planeY=${planeY} wy=${wy}`).not.toBeNull();
          expect(Number.isFinite(solved!.px)).toBe(true);
          expect(Number.isFinite(solved!.pz)).toBe(true);
          expect(Math.hypot(solved!.px, solved!.pz)).toBeLessThanOrEqual(DOME_PLANE.element.r * 1.5 + 1e-9);
        }
      }
    }
  });

  it("returns non-null for a pointer exactly on the horizon where the denominator is 0", () => {
    const model = buildDomeModel(NODES);
    const pitch = DOME_PITCH_MIN;
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    // The uy where denom = F·sp + uy·cp = 0.
    const uy = (-DOME_FOCAL * sp) / cp;
    const wy = model.centerY + uy * model.unit;
    const solved = solveDomePlanePoint(model, DOME_PLANE.domain.y, model.centerX + 50, wy, 0.55, pitch);
    expect(solved).not.toBeNull();
    expect(Number.isFinite(solved!.px)).toBe(true);
    expect(Number.isFinite(solved!.pz)).toBe(true);
  });

  it("does not teleport to the opposite rim when the pointer moves one pixel across the horizon", () => {
    // Past 0− the solution flipped behind the camera to the opposite rim, teleporting the
    // node; a one-unit pointer step may move it at most one step along the rim.
    const model = buildDomeModel(NODES);
    const pitch = DOME_PITCH_MIN;
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const uyHorizon = (-DOME_FOCAL * sp) / cp;
    const wyHorizon = model.centerY + uyHorizon * model.unit;
    let previousValue: { px: number; pz: number } | null = null;
    for (let dwy = 40; dwy >= -40; dwy -= 1) {
      const solved = solveDomePlanePoint(model, DOME_PLANE.domain.y, model.centerX + 50, wyHorizon + dwy * model.unit, 0.55, pitch);
      expect(solved).not.toBeNull();
      if (previousValue !== null) {
        const jump = Math.hypot(solved!.px - previousValue.px, solved!.pz - previousValue.pz);
        expect(jump, `dwy=${dwy}`).toBeLessThan(DOME_PLANE.element.r * 1.5);
      }
      previousValue = solved;
    }
  });
});

describe("dome-view physics: inertia, rubber band and spring", () => {
  it("decays inertia geometrically and snaps to 0 below the threshold", () => {
    let v = 0.002;
    for (let i = 0; i < 600; i++) v = decayOrbitVelocity(v, 16.7);
    expect(v).toBe(0);
    // dt-invariant: the same total time gives the same value however it splits into frames.
    const oneStep = decayOrbitVelocity(0.002, 100);
    let split = 0.002;
    for (let i = 0; i < 10; i++) split = decayOrbitVelocity(split, 10);
    expect(split).toBeCloseTo(oneStep, 12);
  });

  it("pitch is clamped to 0.15–0.95 rad: the cloud is always seen from above", () => {
    // A tier disc seen from below reverses the level order and an edge-on disc loses it, so
    // both are walls; the dissent is in the decision fragment.
    expect(DOME_PITCH_MIN).toBe(0.15);
    expect(DOME_PITCH_MAX).toBe(0.95);
    expect(clampDomePitch(0)).toBe(DOME_PITCH_MIN);
    expect(clampDomePitch(-0.8)).toBe(DOME_PITCH_MIN);
    expect(clampDomePitch(DOME_PITCH_DEFAULT)).toBe(DOME_PITCH_DEFAULT);
    expect(clampDomePitch(2)).toBe(DOME_PITCH_MAX);
    expect(clampDomePitch(-2)).toBe(DOME_PITCH_MIN);
  });

  it("rubber-bands pitch at quarter resistance and stops the overshoot at the cap, so the pole never flips", () => {
    expect(resistDomePitch(DOME_PITCH_MAX + 0.2)).toBeCloseTo(DOME_PITCH_MAX + 0.05, 12);
    expect(resistDomePitch(DOME_PITCH_MIN - 0.2)).toBeCloseTo(DOME_PITCH_MIN - 0.05, 12);
    // However hard the pull, the squash stops at 0.09, never passing π/2.
    expect(resistDomePitch(DOME_PITCH_MAX + 40)).toBeCloseTo(DOME_PITCH_MAX + 0.09, 12);
    expect(resistDomePitch(DOME_PITCH_MAX + 40)).toBeLessThan(Math.PI / 2);
    expect(resistDomePitch(DOME_PITCH_MIN - 40)).toBeCloseTo(DOME_PITCH_MIN - 0.09, 12);
    expect(resistDomePitch(0.3)).toBe(0.3);
  });

  it("converges the drag spring to its target without overshoot (critically damped)", () => {
    const spring = { px: 0, pz: 0, vx: 0, vz: 0 };
    for (let i = 0; i < 200; i++) stepDomeDragSpring(spring, 100, -60, 16.7, 15);
    expect(spring.px).toBeCloseTo(100, 1);
    expect(spring.pz).toBeCloseTo(-60, 1);
    expect(Math.abs(spring.vx)).toBeLessThan(0.1);
  });

  it("domeWorldBounds yields a finite bbox, the input of return to home", () => {
    const model = buildDomeModel(NODES);
    const bounds = domeWorldBounds(model, 0.55, DOME_PITCH_DEFAULT)!;
    expect(bounds.minX).toBeLessThan(bounds.maxX);
    expect(bounds.minY).toBeLessThan(bounds.maxY);
  });

  it("updateDomeFrame keeps the bbox of the drawn positions, the input of the pan leash anchor", () => {
    const model = buildDomeModel(NODES);
    const runtime = createDomeRuntime(model);
    runtime.rampClock = DOME_ASSEMBLE_TOTAL_MS;
    updateDomeFrame(runtime, NODES as unknown as Array<{ id: string; kind: DomeViewKind; x: number; y: number }>, () => 10);
    const b = runtime.drawnBounds!;
    expect(b).not.toBeNull();
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const n of NODES) {
      const off = runtime.frame.get(n.id)!;
      minX = Math.min(minX, n.x + off.dx);
      maxX = Math.max(maxX, n.x + off.dx);
      minY = Math.min(minY, n.y + off.dy);
      maxY = Math.max(maxY, n.y + off.dy);
    }
    expect(b.minX).toBeCloseTo(minX, 9);
    expect(b.maxX).toBeCloseTo(maxX, 9);
    expect(b.minY).toBeCloseTo(minY, 9);
    expect(b.maxY).toBeCloseTo(maxY, 9);
  });
});

describe("dome-view selection reframe and auto-rotate arming", () => {
  it("domeNearestYawTurn picks the equivalent angle nearest the current yaw", () => {
    const TAU = Math.PI * 2;
    expect(domeNearestYawTurn(0.55, 0.6)).toBeCloseTo(0.55, 12);
    expect(domeNearestYawTurn(0.55, 6.6)).toBeCloseTo(0.55 + TAU, 12);
    expect(domeNearestYawTurn(0.55, -5.5)).toBeCloseTo(0.55 - TAU, 12);
    for (const cur of [-9, -2.2, 0, 3.3, 14]) {
      expect(Math.abs(domeNearestYawTurn(0.55, cur) - cur)).toBeLessThanOrEqual(Math.PI + 1e-9);
    }
  });

  it("domeFocusYaw brings the node to the front of the dome (minimum depth)", () => {
    const model = buildDomeModel(NODES);
    for (const id of ["dom-a", "cap-b1", "el-2"]) {
      const coord = model.coords.get(id)!;
      const yaw = domeFocusYaw(coord, 0.9);
      const at = projectDomeCoord(model, coord, yaw, DOME_PITCH_DEFAULT);
      // The theoretical minimum depth is −r·cos(pitch) − py·sin(pitch).
      const r = Math.hypot(coord.px, coord.pz);
      const zMin = -r * Math.cos(DOME_PITCH_DEFAULT) - coord.py * Math.sin(DOME_PITCH_DEFAULT);
      expect(at.z).toBeCloseTo(zMin, 6);
      expect(Math.abs(yaw - 0.9)).toBeLessThanOrEqual(Math.PI + 1e-9);
    }
    // A node on the axis gives no reason to rotate, so the current yaw stands.
    const apex = model.coords.get("atlas")!;
    expect(domeFocusYaw(apex, 1.23)).toBe(1.23);
  });

  it("domeEgoWorldBounds yields a finite bbox from ids in the model and null when none are", () => {
    const model = buildDomeModel(NODES);
    const b = domeEgoWorldBounds(model, ["dom-a", "cap-a1", "ghost-id"], 0.55, DOME_PITCH_DEFAULT);
    expect(b).not.toBeNull();
    expect(b!.minX).toBeLessThanOrEqual(b!.maxX);
    expect(Number.isFinite(b!.minY) && Number.isFinite(b!.maxY)).toBe(true);
    expect(domeEgoWorldBounds(model, ["ghost-id"], 0.55, DOME_PITCH_DEFAULT)).toBeNull();
  });

  it("starts a new runtime with no pose movement", () => {
    const runtime = createDomeRuntime(buildDomeModel(NODES));
    expect(runtime.poseTween).toBeNull();
  });
});

describe("worldToScreen without a depth term matches the flat projection exactly", () => {
  it("the default path is the plain two-line formula", () => {
    const camera = cam(37.5, -18.25, 0.85);
    for (const [wx, wy] of [
      [0, 0],
      [1, 1],
      [-321.125, 654.875],
      [99999, -99999],
    ]) {
      const p = worldToScreen(camera, 1512, 900, wx, wy);
      // The formula written out, so a change to the function body is caught.
      expect(p.x).toBe((wx - 37.5) * 0.85 + 1512 / 2);
      expect(p.y).toBe((wy - -18.25) * 0.85 + 900 / 2);
    }
  });

  it("a depth term with z=0 and lift=0 gives the same coordinates as the default path", () => {
    const camera = cam(5, 9, 1.3);
    const flat = worldToScreen(camera, 800, 600, 123.4, -56.7);
    const zero = worldToScreen(camera, 800, 600, 123.4, -56.7, { z: 0, lift: 0, focal: DOME_FOCAL });
    expect(zero.x).toBeCloseTo(flat.x, 12);
    expect(zero.y).toBeCloseTo(flat.y, 12);
  });
});


describe("depth halo lets the near occlude the far", () => {
  it("widens when near and converges to 0 when far", () => {
    expect(domeHaloPx(0)).toBeCloseTo(DOME_HALO_MAX_PX, 6);
    expect(domeHaloPx(1)).toBeCloseTo(0, 6);
    expect(domeHaloPx(0.3)).toBeGreaterThan(domeHaloPx(0.7));
  });

  it("clamps out-of-range input so a misnormalised frame yields no negative width", () => {
    expect(domeHaloPx(-2)).toBeCloseTo(DOME_HALO_MAX_PX, 6);
    expect(domeHaloPx(9)).toBeCloseTo(0, 6);
  });
});

describe("far-side detail ramp folds only the extra strokes of the back hemisphere, continuously in depth", () => {
  it("is exactly 1 on the front hemisphere, so no pixel on the viewer side changes", () => {
    expect(DOME_DETAIL_FADE_START).toBeGreaterThanOrEqual(0.5);
    for (let u = 0; u <= DOME_DETAIL_FADE_START + 1e-9; u += 0.01) {
      expect(domeDetailFactor(u)).toBe(1);
    }
  });

  it("is 0 past END and decreases monotonically between, 0.5 at the midpoint (smoothstep)", () => {
    expect(domeDetailFactor(DOME_DETAIL_FADE_END)).toBe(0);
    expect(domeDetailFactor(1)).toBe(0);
    expect(domeDetailFactor((DOME_DETAIL_FADE_START + DOME_DETAIL_FADE_END) / 2)).toBeCloseTo(0.5, 9);
    let previousValue = domeDetailFactor(DOME_DETAIL_FADE_START);
    for (let u = DOME_DETAIL_FADE_START; u <= DOME_DETAIL_FADE_END; u += 0.005) {
      const cur = domeDetailFactor(u);
      expect(cur).toBeLessThanOrEqual(previousValue + 1e-12);
      previousValue = cur;
    }
  });
});

describe("tier twist uses one function for hand and program", () => {
  const zero = () => ({ project: 0, domain: 0, capability: 0, element: 0 });

  it("lags deeper tiers further, or the hierarchy reads upside down", () => {
    const lag = zero();
    chargeTierLag(lag, 1);
    expect(lag.project).toBe(0);
    expect(Math.abs(lag.element)).toBeGreaterThan(Math.abs(lag.capability));
    expect(Math.abs(lag.capability)).toBeGreaterThan(Math.abs(lag.domain));
    expect(Math.abs(lag.domain)).toBeGreaterThan(Math.abs(lag.project));
  });

  it("twists against the rotation: a lag, not a lead", () => {
    const lag = zero();
    chargeTierLag(lag, 1);
    expect(lag.element).toBeLessThan(0);
    const back = zero();
    chargeTierLag(back, -1);
    expect(back.element).toBeGreaterThan(0);
  });

  /*
   * Program pose moves (reframe, Recenter) must twist the tiers too, or the same rotation
   * looks like a different object depending on who started it.
   */
  it("twists on program motion too, but weaker than by hand", () => {
    const hand = zero();
    chargeTierLag(hand, 0.2);
    const program = zero();
    chargeTierLag(program, 0.2, DOME_POSE_LAG_SCALE);
    expect(program.element).not.toBe(0);
    expect(Math.abs(program.element)).toBeLessThan(Math.abs(hand.element));
    expect(program.element).toBeCloseTo(hand.element * DOME_POSE_LAG_SCALE, 12);
  });

  it("defaults the multiplier to 1, so a hand drag is 1:1 direct manipulation", () => {
    const a = zero();
    const b = zero();
    chargeTierLag(a, 0.37);
    chargeTierLag(b, 0.37, 1);
    expect(a).toEqual(b);
    expect(a.element).toBeCloseTo(0.37 * DOME_TIER_LAG.element, 12);
  });

  it("accumulates the charge every frame while damping unwinds it separately", () => {
    const lag = zero();
    chargeTierLag(lag, 0.1);
    const once = lag.element;
    chargeTierLag(lag, 0.1);
    expect(lag.element).toBeCloseTo(once * 2, 12);
  });
});

describe("dome handle: where a drag rotates and where it pans", () => {
  const bounds = { minX: -100, minY: -50, maxX: 100, maxY: 50 };

  it("the centre is inside the handle, so a drag on the dome rotates", () => {
    expect(isInsideDomeGrip(bounds, 0, 0)).toBe(true);
  });

  /*
   * An ellipse, not the bbox: corners of the bbox are empty screen that would rotate when
   * dragged. A rectangular test turns this red.
   */
  it("bbox corners are outside the handle, so a drag there pans the map", () => {
    expect(isInsideDomeGrip(bounds, 100, 50)).toBe(false);
    expect(isInsideDomeGrip(bounds, -100, -50)).toBe(false);
  });

  it("axis edges are inside by the margin, so grabbing the dome rim never pans the map", () => {
    // With margin 1.08 the full semi-axis is inside and past 108% is outside.
    expect(isInsideDomeGrip(bounds, 100, 0)).toBe(true);
    expect(isInsideDomeGrip(bounds, 100 * DOME_GRIP_MARGIN + 1, 0)).toBe(false);
  });

  it("a far empty spot is always outside", () => {
    expect(isInsideDomeGrip(bounds, 900, 700)).toBe(false);
  });

  it("nothing drawn means outside, so the default (pan) wins without an object to judge", () => {
    expect(isInsideDomeGrip(null, 0, 0)).toBe(false);
    expect(isInsideDomeGrip({ minX: 5, minY: 5, maxX: 5, maxY: 5 }, 5, 5)).toBe(false);
  });

  it("a flat dome judges vertical by its own radius, not the horizontal one", () => {
    const flat = { minX: -200, minY: -10, maxX: 200, maxY: 10 };
    expect(isInsideDomeGrip(flat, 150, 0)).toBe(true);
    expect(isInsideDomeGrip(flat, 0, 30)).toBe(false);
  });
});

describe("entry sweep is the single source of the drawn pose", () => {
  const nodes: DomeInputNode[] = [
    { id: "p", kind: "project", x: 0, y: 0, parentId: null },
    { id: "d", kind: "domain", x: 100, y: 0, parentId: "p" },
  ];

  it("the drawn pose differs from the raw pose while the sweep lives, and the frame follows the drawn one", () => {
    const model = buildDomeModel(nodes);
    const runtime = createDomeRuntime(model);
    runtime.rampClock = DOME_ASSEMBLE_TOTAL_MS;
    runtime.yaw = 0.3;
    runtime.pitch = DOME_PITCH_DEFAULT;
    runtime.entryClock = 0;
    updateDomeFrame(runtime, nodes, () => 10);
    expect(runtime.drawPitch).toBeGreaterThan(runtime.pitch);
    expect(runtime.drawYaw).toBeLessThan(runtime.yaw);
    const off = runtime.frame.get("d")!;
    const drawn = projectDomeCoord(model, model.coords.get("d")!, runtime.drawYaw, runtime.drawPitch);
    expect(nodes[1].x + off.dx).toBeCloseTo(drawn.wx, 9);
    expect(nodes[1].y + off.dy).toBeCloseTo(drawn.wy, 9);
  });

  it("the drawn pose equals the raw pose once the sweep is spent", () => {
    const model = buildDomeModel(nodes);
    const runtime = createDomeRuntime(model);
    runtime.rampClock = DOME_ASSEMBLE_TOTAL_MS;
    runtime.yaw = 0.3;
    runtime.entryClock = DOME_ENTRY_SWEEP_MS;
    updateDomeFrame(runtime, nodes, () => 10);
    expect(runtime.drawPitch).toBeCloseTo(runtime.pitch, 9);
    expect(runtime.drawYaw).toBeCloseTo(runtime.yaw, 9);
  });

  /*
   * Clearing `entryArmed` alone makes the drawn pose jump the moment the user touches it;
   * a gesture takes over from where things are now.
   */
  it("folds the sweep into the pose on touch, keeping the drawn pose byte for byte", () => {
    const model = buildDomeModel(nodes);
    const runtime = createDomeRuntime(model);
    runtime.rampClock = DOME_ASSEMBLE_TOTAL_MS;
    runtime.yaw = 0.3;
    runtime.entryClock = 400;
    updateDomeFrame(runtime, nodes, () => 10);
    const beforeYaw = runtime.drawYaw;
    const beforePitch = runtime.drawPitch;

    commitDomeEntrySweep(runtime);
    updateDomeFrame(runtime, nodes, () => 10);

    expect(runtime.entryArmed).toBe(false);
    expect(runtime.drawYaw).toBeCloseTo(beforeYaw, 9);
    expect(runtime.drawPitch).toBeCloseTo(beforePitch, 9);
    // The target moves too, or smoothing drags back toward the old one.
    expect(runtime.yawTarget).toBeCloseTo(runtime.yaw, 9);
    expect(runtime.pitchTarget).toBeCloseTo(runtime.pitch, 9);
  });

  it("does nothing when already disarmed, or a second call adds the angle twice", () => {
    const model = buildDomeModel(nodes);
    const runtime = createDomeRuntime(model);
    runtime.entryClock = 400;
    commitDomeEntrySweep(runtime);
    const yaw = runtime.yaw;
    const pitch = runtime.pitch;
    commitDomeEntrySweep(runtime);
    expect(runtime.yaw).toBe(yaw);
    expect(runtime.pitch).toBe(pitch);
  });
});

describe("release projection lands inertia where it means something", () => {
  it("derives the projection distance from the damping constant: velocity times total travel factor", () => {
    // Σ v·d^t dt = v / (−ln d), so the value follows the damping.
    expect(projectOrbitLanding(1, 0.002)).toBeCloseTo(1 + 0.002 * ORBIT_DECAY_TRAVEL_MS, 9);
    expect(projectOrbitLanding(1, 0), "zero velocity stays in place").toBe(1);
  });

  it("domain meridian puts the domain in front (minimum depth) at that angle", () => {
    const nodes: DomeInputNode[] = [
      { id: "p", kind: "project", x: 0, y: 0, parentId: null },
      { id: "d1", kind: "domain", x: 100, y: 0, parentId: "p" },
      { id: "d2", kind: "domain", x: -100, y: 0, parentId: "p" },
      { id: "d3", kind: "domain", x: 0, y: 100, parentId: "p" },
    ];
    const model = buildDomeModel(nodes);
    const yaws = domeFacingYaws(model);
    expect(yaws).toHaveLength(3);
    // Checks the nearest domain at each candidate yaw, so a wrong yaw = −π/2 − θ turns red.
    for (const yaw of yaws) {
      let minZ = Infinity;
      for (const id of ["d1", "d2", "d3"]) {
        const p = projectDomeCoord(model, model.coords.get(id)!, yaw, DOME_PITCH_DEFAULT);
        if (p.z < minZ) minZ = p.z;
      }
      expect(minZ).toBeLessThan(0);
    }
  });

  it("aims inside the window and does nothing outside it", () => {
    const candidates = [0, 1, 2];
    expect(snapOrbitLanding(1.05, candidates, 0.14)).toBeCloseTo(1, 9);
    expect(snapOrbitLanding(1.5, candidates, 0.14)).toBeNull();
  });

  it("treats candidates as 2pi periodic, folding many turns to the nearest equivalent angle", () => {
    const snapped = snapOrbitLanding(1 + 4 * Math.PI + 0.03, [1], 0.14);
    expect(snapped).not.toBeNull();
    expect(snapped! - (1 + 4 * Math.PI)).toBeCloseTo(0, 9);
  });

  it("keeps the default window narrow, or the app moves the place the person set", () => {
    expect(ORBIT_SNAP_WINDOW_RAD).toBeLessThan(0.25);
  });

  /*
   * Solving τ from the release velocity keeps speed continuous when the hand lifts; a
   * fixed τ turns this red.
   */
  it("derives tau from the release velocity: a faster release is shorter", () => {
    const slow = orbitSnapTauMs(0.2, 0.0005);
    const fast = orbitSnapTauMs(0.2, 0.002);
    expect(fast).toBeLessThan(slow);
    expect(orbitSnapTauMs(0.2, 0.002)).toBeCloseTo(100, 6);
  });

  it("keeps the arrival threshold below 1px and above 0, since exponential approach never arrives", () => {
    expect(ORBIT_SNAP_ARRIVE_RAD).toBeGreaterThan(0);
    // 1px on the outer ring ≈ 0.008 rad (the conversion in the constant's doc-block).
    expect(ORBIT_SNAP_ARRIVE_RAD).toBeLessThan(0.008);
  });

  it("clamps tau to its range, preventing both a teleport and a spin that never stops", () => {
    expect(orbitSnapTauMs(0.001, 1)).toBe(ORBIT_SNAP_TAU_MIN_MS);
    expect(orbitSnapTauMs(10, 0.00001)).toBe(ORBIT_SNAP_TAU_MAX_MS);
    // A target behind the direction of travel derives negative and falls to the cap.
    expect(orbitSnapTauMs(-0.2, 0.002)).toBe(ORBIT_SNAP_TAU_MAX_MS);
    expect(orbitSnapTauMs(0.2, 0)).toBe(ORBIT_SNAP_TAU_MAX_MS);
  });
});


describe("coupling cloud lets relations decide positions", () => {
  const nodes: DomeInputNode[] = [
    { id: "p", kind: "project", x: 0, y: 0, parentId: null },
    { id: "a1", kind: "domain", x: 10, y: 0, parentId: "p" },
    { id: "a2", kind: "capability", x: 20, y: 10, parentId: "a1" },
    { id: "a3", kind: "capability", x: 30, y: 20, parentId: "a1" },
    { id: "b1", kind: "domain", x: -10, y: 0, parentId: "p" },
    { id: "b2", kind: "capability", x: -20, y: 10, parentId: "b1" },
    { id: "b3", kind: "capability", x: -30, y: 20, parentId: "b1" },
  ];
  const edges = [
    { sourceId: "a1", targetId: "a2" },
    { sourceId: "a1", targetId: "a3" },
    { sourceId: "a2", targetId: "a3" },
    { sourceId: "b1", targetId: "b2" },
    { sourceId: "b1", targetId: "b3" },
    { sourceId: "b2", targetId: "b3" },
    { sourceId: "a1", targetId: "b1" },
  ];

  const dist = (m: ReturnType<typeof buildDomeModel>, x: string, y: string) => {
    const a = m.coords.get(x)!;
    const b = m.coords.get(y)!;
    return Math.hypot(a.px - b.px, a.py - b.py, a.pz - b.pz);
  };

  /*
   * The cloud reads as a different shape only when connection decides height too; pinning
   * tier heights again turns this red.
   */
  it("releases height from the kind plane, where the shape departs from the dome", () => {
    const cloud = buildDomeModel(nodes, edges);
    const offPlane = nodes.filter((n) => {
      const c = cloud.coords.get(n.id)!;
      return Math.abs(c.py - DOME_PLANE[n.kind].y) > 1;
    });
    expect(offPlane.length, "every node still sits on its kind plane, so this is only a dome variant").toBeGreaterThan(
      nodes.length / 2,
    );
  });

  it("places members of one group closer than members of different groups", () => {
    const cloud = buildDomeModel(nodes, edges);
    const within = (dist(cloud, "a2", "a3") + dist(cloud, "b2", "b3")) / 2;
    const across = (dist(cloud, "a2", "b2") + dist(cloud, "a3", "b3")) / 2;
    expect(within, `within group ${within.toFixed(1)}, across groups ${across.toFixed(1)}`).toBeLessThan(across);
  });

  it("leaves no overlap, so repulsion does work", () => {
    const cloud = buildDomeModel(nodes, edges);
    for (const a of nodes) {
      for (const b of nodes) {
        if (a.id >= b.id) continue;
        expect(dist(cloud, a.id, b.id), `${a.id} and ${b.id} overlap`).toBeGreaterThan(1);
      }
    }
  });

  it("keeps the clusters' centre near the spin axis, or a small rotation swings the cloud off screen", () => {
    const cloud = buildDomeModel(nodes, edges);
    const hearts = nodes.filter((node) => node.kind === "domain").map((node) => cloud.coords.get(node.id)!);
    expect(hearts.length).toBeGreaterThan(1);
    const mx = hearts.reduce((sum, c) => sum + c.px, 0) / hearts.length;
    const mz = hearts.reduce((sum, c) => sum + c.pz, 0) / hearts.length;
    expect(Math.hypot(mx, mz)).toBeLessThan(DOME_FIT_RADIUS * 0.1);
  });

  it("keeps the radius on the dome scale, so camera fit and fog apply alike to both layouts", () => {
    const cloud = buildDomeModel(nodes, edges);
    let maxR = 0;
    for (const c of cloud.coords.values()) maxR = Math.max(maxR, Math.hypot(c.px, c.py, c.pz));
    expect(maxR).toBeCloseTo(DOME_FIT_RADIUS, 6);
  });

  it("is deterministic: the same input gives the same bytes (no randomness)", () => {
    const a = buildDomeModel(nodes, edges);
    const b = buildDomeModel(nodes, edges);
    for (const [id, coordsA] of a.coords) {
      const coordsB = b.coords.get(id)!;
      expect(coordsB.px).toBe(coordsA.px);
      expect(coordsB.py).toBe(coordsA.py);
      expect(coordsB.pz).toBe(coordsA.pz);
    }
  });

  it("keeps the seed layout without relations, having no ground to move it", () => {
    const plain = buildDomeModel(nodes);
    const cloud = buildDomeModel(nodes, []);
    for (const [id, c] of plain.coords) {
      expect(cloud.coords.get(id)).toEqual(c);
    }
  });

  it("fixes the iteration count, or each machine draws a different picture", () => {
    expect(CLOUD_ITERATIONS).toBeGreaterThan(50);
  });

});

describe("layout morph moves nodes instead of cutting", () => {
  const nodes: DomeInputNode[] = [
    { id: "p", kind: "project", x: 0, y: 0, parentId: null },
    { id: "d1", kind: "domain", x: 100, y: 0, parentId: "p" },
    { id: "d2", kind: "domain", x: -100, y: 0, parentId: "p" },
    { id: "c1", kind: "capability", x: 120, y: 40, parentId: "d1" },
    { id: "c2", kind: "capability", x: 140, y: 40, parentId: "d1" },
  ];
  const edges = [
    { sourceId: "d1", targetId: "c1" },
    { sourceId: "d2", targetId: "c2" },
  ];
  const drawnOffset = (runtime: DomeRuntime, id: string) => {
    const f = runtime.frame.get(id)!;
    return { dx: f.dx, dy: f.dy };
  };

  it("keeps middle frames between from and to and clears morph at the end", () => {
    const runtime = createDomeRuntime(buildDomeModel(nodes));
    runtime.rampClock = DOME_ASSEMBLE_TOTAL_MS;
    updateDomeFrame(runtime, nodes, () => 10, 0);
    const before = drawnOffset(runtime, "c2");
    const cloud = buildDomeModel(nodes, edges);
    beginDomeMorph(runtime, cloud, 1000, 750);
    expect(runtime.morph).not.toBeNull();
    updateDomeFrame(runtime, nodes, () => 10, 1000 + 375);
    const mid = drawnOffset(runtime, "c2");
    updateDomeFrame(runtime, nodes, () => 10, 1000 + 750);
    const after = drawnOffset(runtime, "c2");
    expect(runtime.morph).toBeNull();
    const dist = (a: { dx: number; dy: number }, b: { dx: number; dy: number }) => Math.hypot(a.dx - b.dx, a.dy - b.dy);
    expect(dist(before, after)).toBeGreaterThan(1);
    expect(dist(before, mid)).toBeLessThan(dist(before, after));
    expect(dist(mid, after)).toBeLessThan(dist(before, after));
  });

  it("a duration of 0 is a cut, for reduced motion", () => {
    const runtime = createDomeRuntime(buildDomeModel(nodes));
    const cloud = buildDomeModel(nodes, edges);
    beginDomeMorph(runtime, cloud, 1000, 0);
    expect(runtime.morph).toBeNull();
    expect(runtime.model).toBe(cloud);
  });
});

describe("dome-view rest fit", () => {
  it("records the whole-cloud fit and its pose as a copy that later camera writes cannot change", () => {
    const runtime = createDomeRuntime(buildDomeModel(NODES));
    const target = { tx: 10, ty: -20, tscale: 0.8 };
    restDomeAtFit(runtime, target, 0.5, 0.3);
    expect(runtime.fitScale).toBe(0.8);
    target.tx = 99;
    expect(runtime.restFit).toEqual({ tx: 10, ty: -20, tscale: 0.8, yaw: 0.5, pitch: 0.3 });
  });

  it("leaves no earlier nudge to undo: a deselect after a new fit stays on it", () => {
    const runtime = createDomeRuntime(buildDomeModel(NODES));
    runtime.nudgeReturn = { before: { tx: 0, ty: 0, tscale: 1 }, landed: { tx: 10, ty: -20, tscale: 0.8 } };
    restDomeAtFit(runtime, { tx: 10, ty: -20, tscale: 0.8 }, 0.5, 0.3);
    expect(runtime.nudgeReturn).toBeNull();
  });
});

describe("off-screen settling lets the 2D map sleep again after a 3D visit", () => {
  it("rests every remaining motion state", () => {
    const runtime = createDomeRuntime(
      buildDomeModel([{ id: "p", kind: "project", x: 0, y: 0, parentId: null }]),
    );
    runtime.poseTween = { startYaw: 0, startPitch: 0, targetYaw: 1, targetPitch: 0.3, startMs: 0, durationMs: 750 };
    runtime.lag.element = -0.036;
    runtime.yawVel = 0.01;
    runtime.yawSnap = 1.2;
    runtime.entryArmed = true;
    runtime.pitch = DOME_PITCH_MAX + 0.05;
    settleDomeRuntimeOffscreen(runtime);
    expect(runtime.poseTween).toBeNull();
    expect(runtime.lag).toEqual({ project: 0, domain: 0, capability: 0, element: 0 });
    expect(runtime.yawVel).toBe(0);
    expect(runtime.yawSnap).toBeNull();
    expect(runtime.entryArmed).toBe(false);
    expect(runtime.morph).toBeNull();
    expect(runtime.pitch).toBe(DOME_PITCH_MAX);
    expect(runtime.pitchTarget).toBe(runtime.pitch);
  });
});

describe("flick coast cap: inertia past half a turn carries no information", () => {
  it("keeps a velocity under the cap and clips one above it to a half-turn coast", () => {
    expect(clampOrbitReleaseVelocity(0.001)).toBe(0.001);
    expect(clampOrbitReleaseVelocity(-0.001)).toBe(-0.001);
    const capped = clampOrbitReleaseVelocity(0.05);
    expect(capped).toBeLessThan(0.05);
    expect(Math.abs(projectOrbitLanding(0, capped))).toBeCloseTo(ORBIT_COAST_MAX_RAD, 9);
    expect(projectOrbitLanding(0, clampOrbitReleaseVelocity(-0.05))).toBeCloseTo(-ORBIT_COAST_MAX_RAD, 9);
  });

  it("caps at half a turn, past which the front face is lost", () => {
    expect(ORBIT_COAST_MAX_RAD).toBeCloseTo(Math.PI, 12);
  });
});

describe("cloud relaxation slices give the same bytes when cut inside the pair loop", () => {
  const nodes: DomeInputNode[] = [
    { id: "p", kind: "project", x: 0, y: 0, parentId: null },
    ...Array.from({ length: 6 }, (_, i) => ({ id: `d${i}`, kind: "domain" as const, x: i * 40, y: 0, parentId: "p" })),
    ...Array.from({ length: 60 }, (_, i) => ({ id: `c${i}`, kind: "capability" as const, x: i * 7, y: 30 + (i % 5) * 9, parentId: `d${i % 6}` })),
  ];
  const edges = Array.from({ length: 90 }, (_, i) => ({ sourceId: `c${i % 60}`, targetId: `c${(i * 7 + 3) % 60}` }));

  it("gives the same coordinates run in many tiny budgets as run at once", () => {
    const whole = buildDomeModel(nodes, edges);
    const build = beginDomeModelBuild(nodes, edges);
    let calls = 0;
    while (!build.step!(0.02)) {
      calls += 1;
      if (calls > 100000) throw new Error("slicing never finishes");
    }
    expect(calls).toBeGreaterThan(10);
    for (const [id, coord] of whole.coords) expect(build.model.coords.get(id)).toEqual(coord);
  });
});

describe("the cloud past the exact pair ceiling", () => {
  const nodes: DomeInputNode[] = [
    { id: "p", kind: "project", x: 0, y: 0, parentId: null },
    ...Array.from({ length: 12 }, (_, i) => ({ id: `d${i}`, kind: "domain" as const, x: i, y: 0, parentId: "p" })),
    ...Array.from({ length: 150 }, (_, i) => ({ id: `c${i}`, kind: "capability" as const, x: i, y: 1, parentId: `d${i % 12}` })),
    ...Array.from({ length: 800 }, (_, i) => ({ id: `e${i}`, kind: "element" as const, x: i, y: 2, parentId: `c${(i * 37) % 150}` })),
    ...Array.from({ length: 450 }, (_, i) => ({ id: `h${i}`, kind: "element" as const, x: i, y: 3, parentId: "c0" })),
  ];
  const edges = [
    ...nodes.flatMap((node) => (node.parentId === null ? [] : [{ sourceId: node.parentId, targetId: node.id }])),
    ...Array.from({ length: 120 }, (_, i) => ({ sourceId: `e${i * 6}`, targetId: `c${(i * 53) % 150}` })),
  ];

  it("gives the same bytes on every run and however finely it is sliced", () => {
    const members = new Map<number, number>();
    for (const group of findCouplingGroups(nodes.map((node) => node.id), edges)) members.set(group, (members.get(group) ?? 0) + 1);
    expect(Math.max(...members.values()), "a community past the exact ceiling repels on its own octree").toBeGreaterThan(400);
    const whole = buildDomeModel(nodes, edges);
    const again = buildDomeModel(nodes, edges);
    const build = beginDomeModelBuild(nodes, edges);
    let calls = 1;
    while (!build.step!(0.5)) calls += 1;
    expect(calls).toBeGreaterThan(10);
    expect(whole.coords.size).toBe(nodes.length);
    for (const [id, coord] of whole.coords) {
      expect(again.coords.get(id)).toEqual(coord);
      expect(build.model.coords.get(id)).toEqual(coord);
    }
  });

  it("can be drawn before its first step and moves toward the final cloud as iterations finish", () => {
    const build = beginDomeModelBuild(nodes, edges);
    const seed = new Map([...build.model.coords].map(([id, coord]) => [id, { ...coord }]));
    expect(seed.size).toBe(nodes.length);
    expect(Math.max(...[...seed.values()].map((c) => Math.hypot(c.px, c.py, c.pz)))).toBeCloseTo(DOME_FIT_RADIUS, 6);
    const moved = () => [...build.model.coords].some(([id, coord]) => coord.px !== seed.get(id)!.px);
    let done = false;
    while (!done && !moved()) done = build.step!(0.5);
    expect(done).toBe(false);
    while (!build.step!(Number.POSITIVE_INFINITY));
    const final = buildDomeModel(nodes, edges);
    for (const [id, coord] of final.coords) expect(build.model.coords.get(id)).toEqual(coord);
  });
});

describe("domeEdgeFogAlpha x domeEdgeWidthFactor floors the depth ink of relation lines", () => {
  /**
   * A lower bound: the product of the two private floors (0.62 × 0.72). The edge pass holds
   * the product at 0.62 past the crossover, so this passes unless a floor drops sharply.
   */
  const INK_FLOOR = 0.4464;
  const ink = (u: number) => domeEdgeFogAlpha(u) * domeEdgeWidthFactor(u);

  it("leaves the near side unchanged, since the raw ramp product is already above the floor", () => {
    for (const u of [0, 0.05, 0.1]) {
      expect(domeEdgeFogAlpha(u)).toBeCloseTo(domeFogAlpha(u), 9);
      expect(domeEdgeWidthFactor(u)).toBeCloseTo(domeLineWidthFactor(u), 9);
    }
  });

  it("never lets ink fall below the floor at any depth", () => {
    for (let u = 0; u <= 1.0001; u += 0.05) {
      expect(ink(u)).toBeGreaterThanOrEqual(INK_FLOOR - 1e-9);
    }
    // Without the floor the far end drew 3.5% of the near ink, invisible.
    expect(domeFogAlpha(1) * domeLineWidthFactor(1)).toBeLessThan(0.04);
    expect(ink(1) / ink(0)).toBeGreaterThan(0.4);
  });

  it("decreases ink monotonically with depth and never exceeds the near value", () => {
    /*
     * The invariant is on the product: past the crossover alpha rises as width falls, and a
     * rising product would draw a far line stronger than a near one.
     */
    let previous = Infinity;
    for (let u = 0; u <= 1.0001; u += 0.05) {
      const value = ink(u);
      expect(value).toBeLessThanOrEqual(ink(0) + 1e-9);
      expect(value).toBeLessThanOrEqual(previous + 1e-9);
      expect(domeEdgeFogAlpha(u)).toBeLessThanOrEqual(1);
      previous = value;
    }
    expect(domeEdgeWidthFactor(1)).toBeLessThan(domeEdgeWidthFactor(0));
  });

  it("leaves the node ramps alone; the floor is for relation lines only", () => {
    // Node fill and rim read the raw pair; only the edge pass reads the floored one.
    expect(domeFogAlpha(1)).toBeCloseTo(0.09, 9);
    expect(domeLineWidthFactor(1)).toBeCloseTo(0.35, 9);
    expect(domeFogAlpha(0.8)).toBeLessThan(domeEdgeFogAlpha(0.8));
  });
});

/**
 * The floor product reaches the eye only while the stroke covers a device pixel, so the
 * caller converts this device length at its rasterising ratio.
 */
describe("domeEdgeMinWidthPx", () => {
  it("asks for one device pixel, whatever the ratio", () => {
    expect(domeEdgeMinWidthPx(1) * 1).toBeCloseTo(DOME_EDGE_DEVICE_WIDTH_FLOOR, 10);
    expect(domeEdgeMinWidthPx(2) * 2).toBeCloseTo(DOME_EDGE_DEVICE_WIDTH_FLOOR, 10);
    expect(domeEdgeMinWidthPx(3) * 3).toBeCloseTo(DOME_EDGE_DEVICE_WIDTH_FLOOR, 10);
  });

  it("asks for more CSS width the coarser the screen is", () => {
    expect(domeEdgeMinWidthPx(1)).toBeGreaterThan(domeEdgeMinWidthPx(2));
  });

  it("falls back to ratio 1 — the widest floor — rather than to none", () => {
    expect(domeEdgeMinWidthPx(0)).toBe(domeEdgeMinWidthPx(1));
    expect(domeEdgeMinWidthPx(Number.NaN)).toBe(domeEdgeMinWidthPx(1));
    expect(domeEdgeMinWidthPx(-2)).toBe(domeEdgeMinWidthPx(1));
  });
});

/**
 * Asked by the 3D fit before it uses the utility rail's column, on the projection the
 * fit frames.
 */
describe("domeReachesRect", () => {
  const model = buildDomeModel(NODES);
  const yaw = 0.55;
  const pitch = DOME_PITCH_DEFAULT;
  const bounds = domeWorldBounds(model, yaw, pitch)!;
  const tscale = 1;
  const target = { tx: bounds.maxX - 400, ty: (bounds.minY + bounds.maxY) / 2, tscale };

  it("finds the node the rect stands on", () => {
    const column = { left: 880, right: 1000, top: 0, bottom: 800 };
    expect(domeReachesRect(model, yaw, pitch, target, 1000, 800, column, 0)).toBe(true);
  });

  it("reports a column the drawing stays out of as free", () => {
    const column = { left: 920, right: 1000, top: 0, bottom: 800 };
    expect(domeReachesRect(model, yaw, pitch, target, 1000, 800, column, 0)).toBe(false);
    expect(domeReachesRect(model, yaw, pitch, target, 1000, 800, column, 24)).toBe(true);
  });

  it("only covers what stands inside its own height", () => {
    const tiles = { left: 880, right: 1000, top: -400, bottom: -300 };
    expect(domeReachesRect(model, yaw, pitch, target, 1000, 800, tiles, 0)).toBe(false);
  });
});

