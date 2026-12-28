import { afterEach, describe, expect, it, vi } from "vitest";

import { dragTrace, PRESS_HOLD_RELEASE, wheelTrace } from "../../../../../tests/e2e/gesture-kit/gesture-trace";
import type { CameraSample } from "../../../../../tests/helpers/map-motion/camera-motion-judge";
import { openSimulatedMap, type SimulatedMap } from "../../../../../tests/helpers/map-motion/simulated-map";

const ROOM = "1410x840";
const DOMAIN = "domain:agent-access";

let map: SimulatedMap;
afterEach(() => {
  map.close();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const stand = () => {
  const { x, y, scale } = map.probe().camera()!;
  return { x, y, zoom: scale };
};
/** The frames whose camera is not `at`: a map that came back as it was left has none. */
const strayed = (frames: readonly CameraSample[], at: { x: number; y: number; zoom: number }) =>
  frames.filter((f) => Math.hypot(f.x - at.x, f.y - at.y) * at.zoom > 0.5 || Math.abs(f.zoom / at.zoom - 1) > 1e-3);

describe.each([["Flat", false], ["Neural", true]] as const)("leaving %s for another screen and coming back", (_, neural) => {
  it("draws the camera the person left from the first frame", async () => {
    map = await openSimulatedMap({ room: ROOM, neural });
    map.key("+");
    map.key("+");
    map.settle();
    const left = stand();
    expect(strayed(await map.awayAndBack(), left)).toEqual([]);
  });

  it("draws the selection where it stood from the first frame, and letting go of it still returns the view before it", async () => {
    map = await openSimulatedMap({ room: ROOM, neural });
    const before = stand();
    map.press(neural ? map.probe().nodes().find((n) => !n.hidden && n.x > map.canvasWidth() * 0.6)!.id : DOMAIN);
    map.settle();
    const left = stand();
    expect(left).not.toEqual(before);
    expect(strayed(await map.awayAndBack(), left)).toEqual([]);
    map.deselect();
    map.settle();
    expect(strayed([{ t: 0, ...stand() }], before)).toEqual([]);
  });
});

describe.each([["Flat", false], ["Neural", true]] as const)("coming back to %s in a run that reopened it on a stored camera", (_, neural) => {
  it("draws the selection where it stood from the first frame, and letting go of it returns to the stored camera", async () => {
    const at = { x: -300, y: -60, scale: 0.6 };
    map = await openSimulatedMap({ room: ROOM, neural, stored: { flat: at, neural: { ...at, yaw: 1.2, pitch: 0.7 } } });
    const reopened = stand();
    expect(reopened).toEqual({ x: at.x, y: at.y, zoom: at.scale });
    // On Flat a domain the stored camera leaves in the free map; in Neural a concept the panel will cover, so choosing it moves the map.
    map.press(neural ? map.probe().nodes().find((n) => n.x > map.canvasWidth() * 0.8 && n.x < map.canvasWidth() - 40 && n.y > 80 && n.y < 700)!.id : map.dial().clusters.find((c) => map.inView([c.domainId]))!.domainId);
    map.settle();
    const left = stand();
    expect(left).not.toEqual(reopened);
    expect(strayed(await map.awayAndBack(), left)).toEqual([]);
    map.deselect();
    map.settle();
    expect(strayed([{ t: 0, ...stand() }], reopened)).toEqual([]);
  });
});

describe("coming back to Flat", () => {
  it("fits the overview again when the person left it at rest and the window has grown since", async () => {
    map = await openSimulatedMap({ room: ROOM });
    const small = stand();
    map.resizeWindow({ x: 200, y: 60 });
    map.settle();
    const large = stand();
    expect(large.zoom).toBeGreaterThan(small.zoom);
    map.resizeWindow({ x: -200, y: -60 });
    map.settle();
    await map.awayAndBack(() => map.resizeWindow({ x: 200, y: 60 }));
    expect(strayed([{ t: 0, ...stand() }], large)).toEqual([]);
  });
});

describe("coming back to a chosen concept in a narrow window, which folds the index for it", () => {
  it.each(["capability:construction-guidance", DOMAIN])("draws %s at the zoom it was left at, from the first frame until the map rests", async (id) => {
    map = await openSimulatedMap({ room: ROOM });
    // The map of a 1040 by 720 window.
    map.resizeWindow({ x: -370, y: -120 });
    map.settle();
    map.press(id);
    map.settle();
    const left = stand();
    expect(strayed(await map.awayAndBack(), left)).toEqual([]);
  });
});

describe("coming back to Neural", () => {
  /** Where each concept is drawn on screen, how large, and the cloud's turn and tilt. */
  const picture = () => {
    const { yaw, pitch, flight } = map.dome()!;
    return { yaw, pitch, flight, cells: new Map(map.probe().nodes().map(({ id, x, y, radius }) => [id, { x, y, radius }])) };
  };
  /** How far the concept that moved most stands from where it was left, in screen px; a cell of another size or a turned cloud counts too. */
  const offBy = (now: ReturnType<typeof picture>, left: ReturnType<typeof picture>) =>
    Math.max(Math.abs(now.yaw - left.yaw) * 100, Math.abs(now.pitch - left.pitch) * 100, ...[...left.cells].map(([id, was]) => {
      const cell = now.cells.get(id)!;
      return Math.max(Math.hypot(cell.x - was.x, cell.y - was.y), Math.abs(cell.radius - was.radius));
    }));
  const choose = () => {
    const { id } = map.probe().nodes().find((n) => !n.hidden && n.x > map.canvasWidth() * 0.6)!;
    map.press(id);
    map.settle();
    return id;
  };
  const zoomIn = (steps: number) => {
    for (let i = 0; i < steps; i += 1) map.key("+");
    map.settle();
  };
  const turn = async () => {
    await map.stage().play(dragTrace(map.onPage(map.gripGround("grab")), [{ x: 160, y: -30 }], PRESS_HOLD_RELEASE));
    map.settle();
  };
  /** Every frame from the first shows the picture that was left. */
  const comesBackAsLeft = async () => {
    const left = picture();
    const frames = await map.awayAndBack(undefined, picture);
    expect(Math.max(...frames.map((frame) => offBy(frame, left)))).toBeLessThan(0.5);
    expect(frames.at(-1)!.flight).toBe(left.flight);
  };

  it.each([
    ["at rest", () => {}],
    ["with a concept chosen", () => void choose()],
    ["zoomed in on a chosen concept, which now stands outside the map", () => { choose(); zoomIn(6); }],
    ["turned", turn],
    ["turned with a concept chosen, then zoomed", async () => { choose(); await turn(); zoomIn(2); }],
    ["on a concept it flew to", () => { choose(); map.key("Enter"); map.settle(); }],
  ])("draws every concept where it stood, assembled, from the first frame: %s", async (_, leaveIt) => {
    map = await openSimulatedMap({ room: ROOM, neural: true });
    await leaveIt();
    await comesBackAsLeft();
  });

  const inView = ({ x, y }: { x: number; y: number }) => {
    const { width, height } = map.probe().camera()! as unknown as { width: number; height: number };
    return x >= 0 && y >= 0 && x <= width && y <= height;
  };
  const conceptsInView = () => map.probe().nodes().filter(inView).length;
  /** Zooms with the pointer on the emptiest place between the clusters until no concept is left on the map. */
  const zoomIntoAGap = async () => {
    const cells = map.probe().nodes();
    const gaps = cells.flatMap((a) => cells.map((b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }))).filter(inView);
    const roomAt = (at: { x: number; y: number }) => Math.min(...cells.map((cell) => Math.hypot(cell.x - at.x, cell.y - at.y)));
    const gap = gaps.reduce((most, at) => (roomAt(at) > roomAt(most) ? at : most));
    await map.stage().play(wheelTrace(map.onPage(gap), Array.from({ length: 40 }, () => -120)));
    map.settle();
    expect(conceptsInView(), "the map shows a gap").toBe(0);
  };

  it("stays on a gap the person zoomed into, and moves to show a concept only when the window changed size meanwhile", async () => {
    map = await openSimulatedMap({ room: ROOM, neural: true });
    await zoomIntoAGap();
    await comesBackAsLeft();
    await map.awayAndBack(() => map.resizeWindow({ x: -200, y: -60 }));
    expect(conceptsInView()).toBeGreaterThan(0);
  });

  it("lets go of a concept to the view before it was chosen, though the cloud was turned since", async () => {
    map = await openSimulatedMap({ room: ROOM, neural: true });
    const before = stand();
    choose();
    await turn();
    await map.awayAndBack();
    map.deselect();
    map.settle();
    expect(strayed([{ t: 0, ...stand() }], before)).toEqual([]);
  });

  it("stands where a flight was heading when the person left during it, and Escape still flies back", async () => {
    map = await openSimulatedMap({ room: ROOM, neural: true });
    const before = stand();
    const id = choose();
    map.key("Enter");
    map.settle();
    const landed = picture();
    map.key("Escape");
    map.settle();
    map.key("Enter");
    for (let i = 0; i < 12; i += 1) map.drawFrame();
    expect(offBy(picture(), landed), "still flying").toBeGreaterThan(5);
    await map.awayAndBack();
    expect(map.dome()!.flight).toBe(id);
    expect(offBy(picture(), landed)).toBeLessThan(0.5);
    map.key("Escape");
    map.settle();
    expect(strayed([{ t: 0, ...stand() }], before)).toEqual([]);
  });
});
