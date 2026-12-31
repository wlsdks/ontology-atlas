import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { PointerEvent as ReactPointerEvent } from "react";

vi.mock("../../tokens/topology-read-tokens", () => ({ readOntologyMapTokensOrNull: vi.fn(() => ({ hysteresisPx: 4 }) as unknown) }));
const drawn = vi.hoisted(() => ({ plan: null as LensLinePlan | null }));
vi.mock("../frame-draw/lens/lines/lines-frame", () => ({ lastLinePlan: () => drawn.plan }));

import { disc, sceneOf } from "../frame-draw/lens/lines/lines.fixture";
import { nextLineSet, type MapLensLine } from "../frame-draw/lens/lines/line-set";
import { planLines, type LensLinePlan } from "../frame-draw/lens/lines/plan-lines";
import { loadLineDrawing } from "../frame-draw/lens/line-drawing";
import { createTopologyPointerHandlers } from "./topology-pointer-handlers";
import type { PointerHandlerRefs } from "./topology-pointer-types";

const LINE: MapLensLine = { from: "a", to: "b", number: 1 };
const discs = [disc("a", 200, 300), disc("b", 500, 300)];
const set = nextLineSet(null, [LINE], null, { now: 0, wake: () => {} });
const plan = planLines({ set, scene: sceneOf(discs), stands: new Map(discs.map((d) => [d.id, d])), isSettled: true, isMoving: false, ramp: 1, pointed: null, restInk: 0.66, nameGapPx: 6, now: 9, reducedMotion: true });
const { box } = plan.numbers[0]!;
const NUMBER = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
const { a, c, b } = plan.curves[0]!.path;
const ON_LINE = { x: a.x * 0.5625 + c.x * 0.375 + b.x * 0.0625, y: a.y * 0.5625 + c.y * 0.375 + b.y * 0.0625 };

beforeAll(async () => { await loadLineDrawing(); });
afterEach(() => { drawn.plan = null; });

/** A click at `point`, where the press found `nodeId` under it. */
function click(point: { x: number; y: number }, nodeId: string | null, answers: Partial<PointerHandlerRefs>) {
  const ref = <T,>(current: T) => ({ current });
  const handlers = createTopologyPointerHandlers({
    worldRef: ref({ nodes: [], edges: [], neighborMap: new Map(), nodeById: new Map() }), cameraRef: ref({ x: { value: 0, velocity: 0 }, y: { value: 0, velocity: 0 }, scale: { value: 1, velocity: 0 } }),
    cameraTargetRef: ref({ tx: 0, ty: 0, tscale: 1 }), dampingRef: ref(1), cameraAngularFreqRef: ref(null), viewportRef: ref({ width: 1400, height: 800, dpr: 1 }),
    pointerMachineRef: ref({ phase: "pressed", downPoint: point, pressedNodeId: nodeId }), dragHistoryRef: ref([]), camStartAtDownRef: ref({ x: 0, y: 0 }), canvasRectRef: ref({ left: 0, top: 0 }),
    focusedSlugRef: ref(null), hoveredNodeIdRef: ref(null), rippleStartRef: ref(new Map()), reducedMotionRef: ref(false), simRef: ref(null), heatRef: ref(0), nodeDragRef: ref(null),
    dragAffectedSetRef: ref(null), dragStartPosRef: ref(null), overviewScaleRef: ref(1), lastTapRef: ref(null), ...answers,
  } as unknown as PointerHandlerRefs);
  handlers.handlePointerUp({ pointerType: "mouse", pointerId: 1 } as unknown as ReactPointerEvent<HTMLCanvasElement>);
}

/** The pointer at `point`, over bare ground. */
function pointing(answers: Partial<PointerHandlerRefs>) {
  const ref = <T,>(current: T) => ({ current });
  const handlers = createTopologyPointerHandlers({
    worldRef: ref({ nodes: [], edges: [], neighborMap: new Map(), nodeById: new Map() }), cameraRef: ref({ x: { value: 0, velocity: 0 }, y: { value: 0, velocity: 0 }, scale: { value: 1, velocity: 0 } }),
    cameraTargetRef: ref({ tx: 0, ty: 0, tscale: 1 }), dampingRef: ref(1), cameraAngularFreqRef: ref(null), viewportRef: ref({ width: 1400, height: 800, dpr: 1 }),
    pointerMachineRef: ref({ phase: "idle", downPoint: null, pressedNodeId: null }), dragHistoryRef: ref([]), camStartAtDownRef: ref({ x: 0, y: 0 }), canvasRectRef: ref({ left: 0, top: 0 }),
    focusedSlugRef: ref(null), hoveredNodeIdRef: ref(null), rippleStartRef: ref(new Map()), reducedMotionRef: ref(false), simRef: ref(null), heatRef: ref(0), nodeDragRef: ref(null),
    dragAffectedSetRef: ref(null), dragStartPosRef: ref(null), overviewScaleRef: ref(1), lastTapRef: ref(null), ...answers,
  } as unknown as PointerHandlerRefs);
  const currentTarget = { style: {}, getBoundingClientRect: () => ({ left: 0, top: 0 }) };
  return { to: ({ x, y }: { x: number; y: number }) => handlers.handlePointerMove({ pointerType: "mouse", pointerId: 1, buttons: 0, clientX: x, clientY: y, currentTarget } as unknown as ReactPointerEvent<HTMLCanvasElement>), leave: handlers.handlePointerLeave };
}

it("tells the line the pointer came to once, by its number or its stroke, and that it left", () => {
  drawn.plan = plan;
  const onLensLinePoint = vi.fn();
  const { to, leave } = pointing({ onLensLinePress: vi.fn(), onLensLinePoint });
  to(NUMBER);
  to(ON_LINE);
  expect(onLensLinePoint.mock.calls).toEqual([[LINE]]);
  to({ x: 900, y: 700 });
  to({ x: 910, y: 700 });
  expect(onLensLinePoint.mock.calls).toEqual([[LINE], [null]]);
  to(ON_LINE);
  leave();
  expect(onLensLinePoint.mock.calls).toEqual([[LINE], [null], [LINE], [null]]);
});

describe("a click where the lens drew its lines", () => {
  const answers = () => ({ onSelect: vi.fn(), onPaneClick: vi.fn(), onLensLinePress: vi.fn() });

  it("on a number means its line, even over a concept", () => {
    drawn.plan = plan;
    const { onSelect, onPaneClick, onLensLinePress } = answers();
    click(NUMBER, "capability:under", { onSelect, onPaneClick, onLensLinePress });
    expect(onLensLinePress.mock.calls).toEqual([[LINE]]);
    expect([onSelect, onPaneClick].flatMap(({ mock }) => mock.calls)).toEqual([]);
  });

  it("on a line means the line, unless a concept is there", () => {
    drawn.plan = plan;
    const empty = answers();
    click(ON_LINE, null, empty);
    expect(empty.onLensLinePress.mock.calls).toEqual([[LINE]]);
    expect(empty.onPaneClick).not.toHaveBeenCalled();
    const over = answers();
    click(ON_LINE, "capability:over", over);
    expect(over.onLensLinePress).not.toHaveBeenCalled();
    expect(over.onSelect).toHaveBeenCalledWith("capability:over", "canvas-click");
  });

  it("means nothing of theirs once they are gone, or while nobody asks", () => {
    const gone = answers();
    click(NUMBER, "capability:under", gone);
    expect(gone.onLensLinePress).not.toHaveBeenCalled();
    expect(gone.onSelect).toHaveBeenCalled();
    drawn.plan = plan;
    const { onSelect } = answers();
    click(NUMBER, "capability:under", { onSelect });
    expect(onSelect).toHaveBeenCalled();
  });
});
