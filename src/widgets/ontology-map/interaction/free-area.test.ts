import { describe, expect, it } from "vitest";
import {
  measureCanvasInsets,
  measureNameObstacles,
  measureTalkReach,
  collectCanvasObstacles,
  sidePanelSide,
  computeFreeArea,
  SIDE_PANEL_HEIGHT_RATIO,
  type Rect,
} from "./free-area";

const CANVAS: Rect = { x: 64, y: 0, width: 1448, height: 982 };
const RIGHT_POPOVER: Rect = { x: 1128, y: 32, width: 352, height: 813 };

describe("computeFreeArea", () => {
  it("the canvas is unchanged when nothing covers it", () => {
    expect(computeFreeArea(CANVAS, [])).toEqual(CANVAS);
  });

  it("subtracts the right popover (measured geometry)", () => {
    const free = computeFreeArea(CANVAS, [RIGHT_POPOVER]);
    expect(free.x).toBe(64);
    expect(free.width).toBe(1128 - 64);
    // A side panel does not touch the height.
    expect(free.height).toBe(982);
  });

  it("subtracts an explicit desktop inspector from the free area even when shorter than 60%", () => {
    const shortInspector: Rect = {
      x: 1128,
      y: 32,
      width: 352,
      height: 456,
      cameraObstacle: "side-panel",
    };

    expect(computeFreeArea(CANVAS, [shortInspector])).toEqual({
      x: 64,
      y: 0,
      width: 1128 - 64,
      height: 982,
    });
  });

  it("does not subtract an explicit full-width mobile sheet as a left or right panel", () => {
    const mobileSheet: Rect = {
      x: 76,
      y: 72,
      width: 1400,
      height: 456,
      cameraObstacle: "side-panel",
    };

    const free = computeFreeArea(CANVAS, [mobileSheet]);
    // The horizontal half is what this case has always guarded: a full-width sheet
    // is never a left or right inset.
    expect(free.x).toBe(CANVAS.x);
    expect(free.width).toBe(CANVAS.width);
  });

  it("subtracts a full-width sheet toward the edge it is attached to, even when explicit", () => {
    const bottomSheet: Rect = {
      x: 76,
      y: 526,
      width: 1400,
      height: 456,
      cameraObstacle: "side-panel",
    };

    const free = computeFreeArea(CANVAS, [bottomSheet]);
    expect(free.y).toBe(CANVAS.y);
    expect(free.height).toBe(526 - CANVAS.y);
    expect(free.width).toBe(CANVAS.width);
  });

  it("subtracts the left panel from the left", () => {
    const left: Rect = { x: 64, y: 0, width: 320, height: 900 };
    const free = computeFreeArea(CANVAS, [left]);
    expect(free.x).toBe(384);
    expect(free.width).toBe(1512 - 384);
  });

  it("subtracts both side panels", () => {
    const left: Rect = { x: 64, y: 0, width: 320, height: 900 };
    const free = computeFreeArea(CANVAS, [left, RIGHT_POPOVER]);
    expect(free.x).toBe(384);
    expect(free.width).toBe(1128 - 384);
  });

  it("subtracts the top bar from the top", () => {
    const bar: Rect = { x: 64, y: 0, width: 1448, height: 96 };
    const free = computeFreeArea(CANVAS, [bar]);
    expect(free.y).toBe(96);
    expect(free.height).toBe(982 - 96);
    expect(free.width).toBe(1448);
  });

  /**
   * Something covering the whole screen (a sheet or scrim) is not subtracted.
   * Subtracting one leaves no area at all, and then «the centre» is undefined — and
   * with a sheet up it is not a moment to be moving the camera anyway.
   */
  it("does not subtract a scrim that covers everything", () => {
    const scrim: Rect = { x: 64, y: 0, width: 1448, height: 982 };
    expect(computeFreeArea(CANVAS, [scrim])).toEqual(CANVAS);
  });

  it("counts a concept's panel that stands against the talk on the talk's side, past the middle of the canvas or not", () => {
    const canvas: Rect = { x: 52, y: 44, width: 1380, height: 816 };
    const talk: Rect = { x: 920, y: 44, width: 512, height: 816, cameraObstacle: "room" };
    const panel: Rect = { x: 552, y: 56, width: 352, height: 500, cameraObstacle: "side-panel" };
    expect(computeFreeArea(canvas, [talk, panel])).toEqual({ x: 52, y: 44, width: 500, height: 816 });
    expect(sidePanelSide(panel, canvas, [talk, panel])).toBe("right");
    expect(sidePanelSide({ ...panel, x: 64 }, canvas, [talk, panel])).toBe("left");
  });

  it("does not take what covers the whole map beside the talk for a panel, however narrow the window", () => {
    // Measured at 1040×720 with the folder's talk open, under the cover that stands until the map has drawn.
    const canvas: Rect = { x: 52, y: 44, width: 980, height: 636 };
    const room: Rect = { x: 592, y: 44, width: 440, height: 636, cameraObstacle: "room" };
    const cover: Rect = { x: 52, y: 44, width: 540, height: 628 };
    const inspector: Rect = { x: 268, y: 60, width: 312, height: 600, cameraObstacle: "side-panel" };

    expect(sidePanelSide(cover, canvas, [room, cover])).toBeNull();
    expect(computeFreeArea(canvas, [room, cover])).toEqual({ ...canvas, width: 540 });
    expect(sidePanelSide(inspector, canvas, [room, inspector])).toBe("right");
  });

  it("does not subtract small islands (chips, tooltips)", () => {
    const chip: Rect = { x: 600, y: 400, width: 120, height: 40 };
    expect(computeFreeArea(CANVAS, [chip])).toEqual(CANVAS);
  });

  it("ignores what does not overlap the canvas", () => {
    const elsewhere: Rect = { x: 2000, y: 0, width: 300, height: 900 };
    expect(computeFreeArea(CANVAS, [elsewhere])).toEqual(CANVAS);
  });

  /**
   * Two side panels overshooting each other so the area inverts.
   *
   * ⚠️ The widths must not be generous — the moment a rectangle passes 60% of the
   * canvas width it counts as «a side panel and a top bar» and is **not subtracted
   * at all** (the module's rule). This case was first written with w900 (= 0.62) and
   * tripped that rule: the case was wrong, not the code.
   */
  it("falls back to the canvas when two vertical panels overlap and invert the area", () => {
    const left: Rect = { x: 64, y: 0, width: 700, height: 900 };
    const rightPanel: Rect = { x: 600, y: 0, width: 500, height: 900 };
    expect(computeFreeArea(CANVAS, [left, rightPanel])).toEqual(CANVAS);
  });

  it("the vertical-panel ratio separates the two measured groups", () => {
    // popover 813/982 = 0.83 → a side panel · top toolbar ~96/982 = 0.10 → not one
    expect(RIGHT_POPOVER.height / CANVAS.height).toBeGreaterThan(SIDE_PANEL_HEIGHT_RATIO);
    expect(96 / CANVAS.height).toBeLessThan(SIDE_PANEL_HEIGHT_RATIO);
  });
});

describe("measureCanvasInsets", () => {
  /**
   * A minimal DOM stand-in — only what `collectCanvasObstacles` uses. jsdom has no
   * layout, so every `getBoundingClientRect` returns 0; without planting those
   * values this test would **measure the environment** (a trap this file has already
   * fallen into once).
   */
  const fakeCanvas = (
    panels: (Omit<Rect, "cameraObstacle"> & { hidden?: boolean; cameraObstacle?: "side-panel" | "room" | "none"; modal?: boolean })[],
  ) => {
    const make = (
      r: Omit<Rect, "cameraObstacle">,
      hidden?: boolean,
      cameraObstacle?: "side-panel" | "room" | "none",
      modal?: boolean,
    ) => {
      const divElement = document.createElement("div");
      divElement.getBoundingClientRect = (() => ({
        x: r.x, y: r.y, width: r.width, height: r.height,
        left: r.x, top: r.y, right: r.x + r.width, bottom: r.y + r.height,
        toJSON: () => ({}),
      })) as typeof divElement.getBoundingClientRect;
      if (hidden) divElement.style.display = "none";
      if (cameraObstacle) divElement.dataset.topologyCameraObstacle = cameraObstacle;
      if (modal) divElement.setAttribute("aria-modal", "true");
      return divElement;
    };
    document.body.innerHTML = "";
    const canvas = make({ x: 64, y: 0, width: 1448, height: 982 });
    document.body.append(canvas);
    for (const p of panels) {
      document.body.append(make(p, p.hidden, p.cameraObstacle, p.modal));
    }
    return canvas;
  };

  it("keeps explicit side panels inside a generic full-canvas wrapper in measured free space", () => {
    const left: Rect = { x: 64, y: 148, width: 324, height: 456, cameraObstacle: "side-panel" };
    const right: Rect = { x: 1128, y: 32, width: 352, height: 456, cameraObstacle: "side-panel" };
    const canvas = fakeCanvas([CANVAS, left, right]);
    const wrapper = canvas.nextElementSibling!;
    const leftPanel = wrapper.nextElementSibling!;
    const rightPanel = leftPanel.nextElementSibling!;
    wrapper.append(leftPanel, rightPanel);
    const obstacles = collectCanvasObstacles(canvas, CANVAS);
    expect(obstacles).toContainEqual(left);
    expect(obstacles).toContainEqual(right);
    expect(measureCanvasInsets(canvas, CANVAS)).toEqual({ left: 324, right: 384 });
    expect(computeFreeArea(CANVAS, obstacles)).toEqual({ x: 388, y: 0, width: 740, height: 982 });
  });

  it("counts nested explicit side-panel declarations once without growing their edge inset", () => {
    const left: Rect = { x: 64, y: 148, width: 324, height: 456, cameraObstacle: "side-panel" };
    const nested: Rect = { x: 80, y: 164, width: 280, height: 400, cameraObstacle: "side-panel" };
    const canvas = fakeCanvas([CANVAS, left, nested]);
    const wrapper = canvas.nextElementSibling!;
    const panel = wrapper.nextElementSibling!;
    panel.append(panel.nextElementSibling!);
    wrapper.append(panel);
    const obstacles = collectCanvasObstacles(canvas, CANVAS);
    expect(obstacles.filter((obstacle) => obstacle.cameraObstacle === "side-panel")).toEqual([left]);
    expect(measureCanvasInsets(canvas, CANVAS)).toEqual({ left: 324, right: 0 });
  });

  it("measures the right popover as a right inset (measured geometry)", () => {
    const canvas = fakeCanvas([RIGHT_POPOVER]);
    const insets = measureCanvasInsets(canvas, CANVAS);
    // canvas right edge (1512) − popover left (1128) = 384 (matching the measurement)
    expect(insets).toEqual({ left: 0, right: 384 });
  });

  it("measures an explicit short inspector as a right camera obstacle too", () => {
    const canvas = fakeCanvas([
      {
        x: 1128,
        y: 32,
        width: 352,
        height: 456,
        cameraObstacle: "side-panel",
      },
    ]);

    expect(measureCanvasInsets(canvas, CANVAS)).toEqual({ left: 0, right: 384 });
  });

  it("does not mistake an explicit mobile sheet spanning the screen for a side panel", () => {
    const canvas = fakeCanvas([
      {
        x: 76,
        y: 72,
        width: 1400,
        height: 456,
        cameraObstacle: "side-panel",
      },
    ]);

    expect(measureCanvasInsets(canvas, CANVAS)).toEqual({ left: 0, right: 0 });
  });

  it("measures the left panel as a left inset", () => {
    const canvas = fakeCanvas([{ x: 64, y: 0, width: 324, height: 900 }]);
    expect(measureCanvasInsets(canvas, CANVAS)).toEqual({ left: 324, right: 0 });
  });

  it("does not count a modal sheet as a side inset, the frame where the search palette disappears", () => {
    const canvas = fakeCanvas([{ x: 400, y: 64, width: 576, height: 640, modal: true }, RIGHT_POPOVER]);
    expect(measureCanvasInsets(canvas, CANVAS)).toEqual({ left: 0, right: 384 });
  });

  it("does not count a transient surface that declares itself a non-obstacle", () => {
    const canvas = fakeCanvas([{ x: 64, y: 0, width: 324, height: 900, cameraObstacle: "none" }]);
    expect(measureCanvasInsets(canvas, CANVAS)).toEqual({ left: 0, right: 0 });
  });

  it("does not count a hidden panel", () => {
    const canvas = fakeCanvas([{ ...RIGHT_POPOVER, hidden: true }]);
    expect(measureCanvasInsets(canvas, CANVAS)).toEqual({ left: 0, right: 0 });
  });

  it("counts the panels of a screen prepared behind the one showing, and not a panel hidden beside the map", () => {
    const list = { x: 64, y: 24, width: 324, height: 930 };
    const canvas = fakeCanvas([list]);
    document.body.setAttribute("aria-hidden", "true");
    expect(measureCanvasInsets(canvas, CANVAS)).toEqual({ left: 324, right: 0 });
    document.body.removeAttribute("aria-hidden");
    for (const panel of document.body.children) if (panel !== canvas && !panel.contains(canvas)) panel.setAttribute("aria-hidden", "true");
    expect(measureCanvasInsets(canvas, CANVAS)).toEqual({ left: 0, right: 0 });
  });

  it("top and bottom bars do not leak into the left and right insets", () => {
    const canvas = fakeCanvas([{ x: 64, y: 0, width: 1448, height: 96 }]);
    expect(measureCanvasInsets(canvas, CANVAS)).toEqual({ left: 0, right: 0 });
  });
});

describe("measureTalkReach", () => {
  it("counts the room held for the talk before its panel is drawn, and neither an empty room nor a concept's panel", () => {
    let talk = 520;
    const at = (x: number, width: number) => ({ left: x, right: x + width, top: 0, bottom: 800, x, y: 0, width, height: 800, toJSON: () => null }) as DOMRect;
    document.body.innerHTML = '<canvas></canvas><aside data-topology-camera-obstacle="side-panel"></aside><div data-talk-room=""></div>';
    const [canvas, inspector, room] = [...document.body.children] as [Element, Element, Element];
    canvas.getBoundingClientRect = () => at(64, 1346);
    inspector.getBoundingClientRect = () => at(500, 352);
    room.getBoundingClientRect = () => at(1410 - talk, talk);
    expect(measureTalkReach(canvas)).toBe(520);
    talk = 0;
    expect(measureTalkReach(canvas)).toBe(0);
  });
});

describe("measureNameObstacles", () => {
  const placed = (tag: string, r: { x: number; y: number; width: number; height: number }) => {
    const htmlElement = document.createElement(tag);
    htmlElement.getBoundingClientRect = (() => ({
      x: r.x, y: r.y, width: r.width, height: r.height, left: r.x, top: r.y, right: r.x + r.width, bottom: r.y + r.height, toJSON: () => ({}),
    })) as typeof htmlElement.getBoundingClientRect;
    return htmlElement;
  };

  it("covers each side panel out to its canvas edge, the key, and only the tool row's controls, in canvas pixels", () => {
    document.body.innerHTML = "";
    const canvas = placed("canvas", { x: 64, y: 0, width: 1448, height: 949 });
    const explorer = placed("aside", { x: 88, y: 24, width: 300, height: 691 });
    const detail = placed("aside", { x: 1128, y: 32, width: 352, height: 599 });
    detail.dataset.topologyCameraObstacle = "side-panel";
    const key = placed("div", { x: 456, y: 885, width: 648, height: 16 });
    key.dataset.mapNameObstacle = "";
    const lane = placed("div", { x: 412, y: 24, width: 692, height: 88 });
    lane.dataset.mapNameObstacle = "controls";
    lane.setAttribute("style", "pointer-events: none");
    const tiles = placed("div", { x: 412, y: 24, width: 168, height: 36 });
    tiles.setAttribute("style", "pointer-events: auto");
    tiles.append(placed("button", { x: 412, y: 24, width: 36, height: 36 }));
    lane.append(tiles);
    document.body.append(canvas, explorer, detail, key, lane);

    const explorerBox = { minX: 0, maxX: 324, minY: 24, maxY: 715 };
    const chrome = [{ minX: 392, maxX: 1040, minY: 885, maxY: 901 }, { minX: 348, maxX: 516, minY: 24, maxY: 60 }];
    expect(measureNameObstacles(canvas, { left: true, right: true })).toEqual([explorerBox, { minX: 1064, maxX: 1448, minY: 32, maxY: 631 }, ...chrome]);
    expect(measureNameObstacles(canvas, { left: true, right: false }), "a folding detail panel no longer holds names off").toEqual([explorerBox, ...chrome]);
  });

  it("counts a pass-through side lane as its panel alone, not the empty column below it", () => {
    document.body.innerHTML = "";
    const canvas = placed("canvas", { x: 64, y: 0, width: 1448, height: 949 });
    // The INDEX slot runs the column; its panel ends at 524 and takes the pointer.
    const slot = placed("div", { x: 88, y: 24, width: 300, height: 804 });
    slot.dataset.mapNameObstacle = "controls";
    slot.setAttribute("style", "pointer-events: none");
    const index = placed("aside", { x: 88, y: 24, width: 300, height: 500 });
    index.setAttribute("style", "pointer-events: auto");
    slot.append(index);
    document.body.append(canvas, slot);

    const obstacles = measureNameObstacles(canvas, { left: true, right: true });
    expect(obstacles, "the panel, out to the canvas edge").toEqual([{ minX: 0, maxX: 324, minY: 24, maxY: 524 }]);
    expect(measureNameObstacles(canvas, { left: false, right: true }), "a folding side holds no name off").toEqual([]);
  });

  it("lets no menu or popover hold names off, open or closed, while the inspector it may stand in still does", () => {
    document.body.innerHTML = "";
    const canvas = placed("canvas", { x: 64, y: 0, width: 1664, height: 1084 });
    // The view menu: taller than the side-panel share, left of the centre, as at 1728x1084.
    const menu = placed("div", { x: 760, y: 64, width: 308, height: 700 });
    menu.dataset.transientSurface = "menu";
    menu.append(placed("button", { x: 766, y: 80, width: 296, height: 44 }));
    const list = placed("div", { x: 412, y: 64, width: 320, height: 700 });
    list.dataset.transientSurface = "anchored";
    const slot = placed("div", { x: 1340, y: 32, width: 352, height: 599 });
    slot.dataset.topologyCameraObstacle = "side-panel";
    const inspector = placed("aside", { x: 1340, y: 32, width: 352, height: 599 });
    inspector.dataset.transientSurface = "anchored";
    slot.append(inspector);
    document.body.append(canvas, menu, list, slot);

    expect(measureNameObstacles(canvas, { left: true, right: true })).toEqual([{ minX: 1276, maxX: 1664, minY: 32, maxY: 631 }]);
    expect(measureCanvasInsets(canvas, { x: 64, y: 0, width: 1664, height: 1084 })).toEqual({ left: 0, right: 388 });
  });
});

describe("a panel folding inside a narrowing frame", () => {
  const place = (el: HTMLElement, r: Rect) => {
    el.getBoundingClientRect = () => ({ ...r, left: r.x, top: r.y, right: r.x + r.width, bottom: r.y + r.height, toJSON: () => ({}) }) as DOMRect;
    return el;
  };

  it("covers only what the frame still shows of it, and nothing once the frame is shut", () => {
    document.body.innerHTML = "";
    const canvas = place(document.createElement("canvas"), { x: 0, y: 0, width: 1448, height: 900 });
    const frame = document.createElement("div");
    frame.style.overflow = "hidden";
    const dock = place(document.createElement("aside"), { x: 1048, y: 0, width: 400, height: 900 });
    dock.dataset.topologyCameraObstacle = "side-panel";
    frame.append(dock);
    document.body.append(canvas, frame);
    place(frame, { x: 1248, y: 0, width: 200, height: 900 });
    expect(collectCanvasObstacles(canvas, { x: 0, y: 0, width: 1448, height: 900 }).map(({ x, width }) => [x, width])).toEqual([[1248, 200], [1248, 200]]);
    place(frame, { x: 1448, y: 0, width: 0, height: 900 });
    expect(collectCanvasObstacles(canvas, { x: 0, y: 0, width: 1448, height: 900 })).toEqual([]);
  });
});
