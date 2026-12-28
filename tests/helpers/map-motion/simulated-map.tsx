import { act, fireEvent, render } from "@testing-library/react";
import { createTranslator } from "use-intl";

import { PANEL_MOVE_MS } from "@/shared/config/agent/agent-panel";
import { OntologyMap, refreshIndexDependentTokens, requestOntologyMapFrame, tellMapRoomMoves, type DialLabels, type NeuralLabels } from "@/widgets/ontology-map";

import messages from "../../../messages/en.json";
import chromeRecord from "../../fixtures/map-vault/flat-map-chrome.json";
import type { AtlasMapProbe, NeuralGrip } from "../../e2e/atlas-map-probe";
import { readAtlasMapPose } from "../../e2e/gesture-kit/map-pose";
import type { DialProbe } from "../../../src/widgets/ontology-map/dial/dial-shapes";
import type { HeldMapCamera } from "../../../src/widgets/ontology-map/ui/camera/held-camera";
import type { CameraSample } from "./camera-motion-judge";
import { FROZEN_GRAPH } from "./frozen-graph";
import { countingContext } from "./silent-canvas";
import { FRAME_MS } from "./simulated-clock";
import { takeSimulatedStage } from "./simulated-stage";
import { Chrome, standInForPage, type Box, type ChromeBoxes, type Lanes } from "./stand-in-page";
import { sampleOf, type Sample } from "./star-motion-judge";

/**
 * The app's Flat map with everything between a press and a painted frame real: the component, its
 * pointer handlers, the camera, the physics, the Rust layout, the attention and the paint. Only what
 * a browser supplies is stood in for (`stand-in-page.tsx`), and the chrome round the map stands
 * where `flat-map-surroundings.probe.ts` found it in the running app.
 */

type ChromeState = { canvas: Box; lanes: Lanes; boxes: ChromeBoxes };
type Around = Record<"rest" | "domain" | "capability", ChromeState>;
const CHROME = chromeRecord as unknown as Record<string, Around>;
export type Room = "1410x840" | "1280x800" | "1512x949" | "1920x1080";

const tDial = createTranslator({ locale: "en", messages, namespace: "mapDial" });
export const DIAL_LABELS: DialLabels = {
  units: (capabilities, elements) => tDial("units", { capabilities, elements }),
  stale: (count) => tDial("stale", { count }),
  orphans: (count) => tDial("orphans", { count }),
  more: (count) => tDial("more", { count }),
  moreMembers: (count) => tDial("moreMembers", { count }),
  lessMembers: (count) => tDial("lessMembers", { count }),
  connectionCount: (count) => tDial("connectionCount", { count }),
  reading: (read, total) => tDial("reading", { read, total }),
  settling: () => tDial("settling"),
  linksShown: (shown, total) => tDial("linksShown", { shown, total }),
  noDomain: (count) => tDial("noDomain", { count }),
  reachNeeds: (count) => tDial("reachNeeds", { count }),
  reachNeededBy: (count) => tDial("reachNeededBy", { count }),
  reachNone: () => tDial("reachNone"),
};

const tNeural = createTranslator({ locale: "en", messages, namespace: "topology.light3d" });
const tHex = createTranslator({ locale: "en", messages, namespace: "topology.hexBoard" });
const NEURAL_LABELS: NeuralLabels = {
  domainMeta: ({ capabilities, elements }) => tHex("domainMeta", { capabilities, elements }),
  focusFacts: ({ needs, usedBy, impact }) => [tNeural("focusFacts", { needs, users: usedBy }), ...(impact === undefined ? [] : [tNeural("focusImpact", { count: impact })])].join(" · "),
};
const NO_EVIDENCE: ReadonlyMap<string, "current" | "stale" | "unknown"> = new Map();

/** Consecutive frames with the camera and every attention motion at rest that make the map still, as `settle.ts` counts them. */
const STILL_FRAMES = 8;
/** A hang detector: no motion of the map lasts ten seconds. */
const LONGEST_MOTION_FRAMES = 600;

/** The page folds its index beside a selection on Flat in a window narrower than this (`resolve-contextual-index-state.ts`). */
const FLAT_SELECTION_KEEPS_INDEX_FROM_PX = 1280;
/** The index and its tab stand within this much of the map's left edge, taller than the key beside them. */
const INDEX_LANE_PX = 330;
const INDEX_LANE_LEAST_HEIGHT_PX = 60;

/** How far from the edge of Neural's grip a press meant for one side of it lands, px. */
const GRIP_EDGE_PX = 4;
/** The agent dock's movement over the map, in frames. */
const DOCK_MOVE_FRAMES = Math.ceil(PANEL_MOVE_MS / FRAME_MS);

/** The map remembers the poses of the folder it last drew (`flat-graph/scene.ts`), so each opening is its own folder, as each page load is a fresh one. */
let opened = 0;

/** The folder the next opening draws, for a request made before its map stands. */
export const nextSimulatedFolder = (): string => `folder-${opened + 1}`;

type DomeState = { yaw: number; pitch: number; ramp: number; entryArmed: boolean; settling: boolean; poseTween: boolean; orbiting: boolean; lag: Record<string, number>; flight: string | null; grip: NeuralGrip };
/** The detail panel's way out: the page counts it open until it has left, which Neural waits for. */
const PANEL_EXIT_MS = 200;
type HostState = { selected: string | null; panel: boolean; dock: boolean; fits: number; replays: number };
const kindOf = (id: string | null) => (id === null ? "rest" : id.startsWith("domain:") ? "domain" : "capability");

/** The map as `HomePage` mounts it on Flat, beside the chrome of the state it is in. */
function Host({ graph, neural, stored, state, folder, around, panelHover, onSelect, onReplaying }: { graph: typeof FROZEN_GRAPH; neural: boolean; stored: HeldMapCamera | null; state: HostState; folder: string; around: ChromeState; panelHover: { current: string | null }; onSelect: (id: string | null) => void; onReplaying: (running: boolean) => void }) {
  return (
    <>
      <div data-map-box=""><OntologyMap
        nodes={graph.nodes} edges={graph.edges} dialLabels={DIAL_LABELS} view3d={neural} neuralLabels={NEURAL_LABELS} domeEvidence={NO_EVIDENCE} focus={{ selectedSlug: state.selected }}
        dataSourceKey={folder} assembleOnOpen={false} fitViewToken={state.fits} relayoutToken={0} canvasLabel="Map"
        growthReplayToken={state.replays} onGrowthReplayingChange={onReplaying}
        onSelect={onSelect} onPaneClick={() => onSelect(null)} detailPanelVisible={state.panel} heldCamera={stored} panelHoverNodeIdRef={panelHover}
      /></div>
      <Chrome boxes={around.boxes} />
    </>
  );
}

export type SimulatedMap = Awaited<ReturnType<typeof openSimulatedMap>>;

/** Opens `graph`, the frozen vault unless given, on Flat, or on Neural when `neural`, in a window of `room`, settled, as a returning person finds it; `stored` is the camera the last run left. */
export async function openSimulatedMap({ room, graph = FROZEN_GRAPH, neural = false, stored = null, dock = false, reducedMotion = false }: { room: Room; graph?: typeof FROZEN_GRAPH; neural?: boolean; stored?: HeldMapCamera | null; dock?: boolean; reducedMotion?: boolean }) {
  /** How much wider and taller the window is than the recorded one. */
  let grown = { x: 0, y: 0 };
  let indexFolded = false;
  const around = ({ selected, dock: docked }: HostState): ChromeState => {
    const places = CHROME[`${room} dock ${docked ? "open" : "closed"}`];
    if (!places) throw new Error(`flat-map-chrome.json holds no ${room} window with the dock ${docked ? "open" : "closed"}: record it`);
    const { canvas, lanes, boxes } = places[kindOf(selected)];
    const gaveWay = !neural && selected !== null && canvas.x + canvas.width + grown.x < FLAT_SELECTION_KEEPS_INDEX_FROM_PX;
    // A folded index leaves its tab and the tab's lane, as the open dock's does.
    const folded = () => CHROME[`${room} dock open`]![kindOf(selected)];
    const atIndex = (b: ChromeBoxes[number]) => b.box.x + b.box.width <= canvas.x + INDEX_LANE_PX && b.box.height > INDEX_LANE_LEAST_HEIGHT_PX;
    const middle = { x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height / 2 };
    const moved = (b: Box): Box => ({ ...b, x: b.x + (b.x > middle.x ? grown.x : 0), y: b.y + (b.y > middle.y ? grown.y : 0) });
    return {
      canvas: { ...canvas, width: canvas.width + grown.x, height: canvas.height + grown.y },
      lanes: gaveWay ? { ...lanes, left: folded().lanes.left } : lanes,
      boxes: [...(gaveWay ? folded().boxes.filter(atIndex) : []), ...boxes.filter((b) => !(gaveWay && atIndex(b)) && !(indexFolded && b.testId === "topology-index-panel"))].map((b) => ({ ...b, box: moved(b.box), controls: b.controls.map(moved) })),
    };
  };
  let state: HostState = { selected: null, panel: false, dock: false, fits: 0, replays: 0 };
  let replaying = false;
  let replayStarts = 0;
  let canvasBox = around(state).canvas;

  const paint = countingContext();
  const { clock, setLanes, boxesChanged } = standInForPage({
    context: () => paint.context,
    boxOf: (element) => (element.closest("[data-map-box]") ? canvasBox : null),
    lanes: () => around(state).lanes,
    reducedMotion,
  });

  const folder = nextSimulatedFolder();
  opened += 1;
  let away = false;
  const panelHover = { current: null as string | null };
  const host = () => away ? <></> : <Host graph={graph} neural={neural} stored={stored} state={state} folder={folder} around={around(state)} panelHover={panelHover} onSelect={(selected) => show({ selected })} onReplaying={(running) => { replaying = running; if (running) replayStarts += 1; }} />;
  const view = render(host());
  function show(next: Partial<HostState>): void {
    const { left } = around(state).lanes;
    state = { ...state, ...next };
    // The page marks the index folded before it draws, and the map reads its lanes again.
    if (around(state).lanes.left !== left) {
      setLanes();
      refreshIndexDependentTokens();
    }
    if (state.selected !== null) state.panel = true;
    else if (state.panel && next.selected === null) setTimeout(() => act(() => show({ panel: state.selected !== null })), PANEL_EXIT_MS);
    view.rerender(host());
  }
  let canvas = view.getByTestId("ontology-map-canvas") as HTMLCanvasElement;
  const probe = () => (window as unknown as { __atlasMap: AtlasMapProbe }).__atlasMap;
  const watchers = new Set<() => void>();
  const drawFrame = (ms?: number) => {
    clock.drawFrame(ms);
    for (const watch of watchers) watch();
  };
  const dial = () => probe().dial!() as DialProbe;
  const set = (next: Partial<HostState>) => act(() => {
    show(next);
    setLanes();
    // As the page does when its index opens or closes.
    refreshIndexDependentTokens();
  });

  /** Neural's own pose, its assembly and whether it still moves. */
  const dome = () => (probe() as unknown as { dome: () => DomeState | null }).dome();
  /** Whether the view's own motion rests: Flat's attention, or Neural's assembly, layout, flight and turn, and the tiers a turn left behind. */
  const viewRests = () => {
    if (!neural) return probe().dialMotionSettled!();
    const d = dome();
    return d !== null && d.ramp >= 1 && !d.entryArmed && !d.settling && !d.poseTween && !d.orbiting && Object.values(d.lag).every((behind) => behind === 0);
  };

  /** Draws until the camera and the attention motion hold still; frame `i` lasts `msOf(i)`. */
  const settle = (msOf: (frame: number) => number | undefined = () => undefined): void => {
    let still = 0;
    let was = "";
    for (let i = 0; i < LONGEST_MOTION_FRAMES; i += 1) {
      drawFrame(msOf(i));
      const { x, y, scale, width } = probe().camera()!;
      const target = probe().cameraTarget!()!;
      const arrived = Math.hypot(x - target.x, y - target.y) < 0.5 && Math.abs(scale - target.scale) < 1e-4;
      const at = `${x.toFixed(1)} ${y.toFixed(1)} ${scale.toFixed(4)} ${width} ${neural ? `${dome()?.yaw.toFixed(4)} ${dome()?.pitch.toFixed(4)}` : ""}`;
      still = arrived && viewRests() && state.panel === (state.selected !== null) && at === was ? still + 1 : 0;
      was = at;
      if (still >= STILL_FRAMES) return;
    }
    throw new Error("the simulated map never came to rest");
  };

  const drewWorld = () => (neural ? dome() !== null && probe().nodes().length > 0 : dial().owns === true);
  // The layout answers through promises; frames are drawn between them until the first world is drawn.
  const drawFirstWorld = async () => {
    for (let i = 0; i < 200 && !drewWorld(); i += 1) {
      await act(() => new Promise<void>((resolve) => setImmediate(resolve)));
      drawFrame();
    }
    if (!drewWorld()) throw new Error("the simulated map never drew its first world");
  };
  await drawFirstWorld();
  settle();
  const record = <T,>(take: () => T, run: () => void, msOf?: (frame: number) => number): T[] => {
    const samples: T[] = [];
    const watch = () => void samples.push(take());
    watchers.add(watch);
    run();
    settle(msOf);
    watchers.delete(watch);
    return samples;
  };
  const takeCamera = (): CameraSample => {
    const { x, y, scale } = probe().camera()!;
    return { t: clock.now(), zoom: scale, x, y };
  };
  /**
   * Opens or closes the agent dock over the map, whose canvas keeps its size, and draws until the map
   * rests: the page holds the new room first, then says so (`follow-panel.ts`). `during` runs in each
   * frame of the movement with the share of it done.
   */
  const moveDock = (open: boolean, during?: (share: number) => void) => {
    // The page refits the overview as the dock's close brings its index back, but never under a selection.
    set({ dock: open, fits: state.fits + (!open && state.selected === null ? 1 : 0) });
    act(() => tellMapRoomMoves({ durationMs: reducedMotion ? 0 : PANEL_MOVE_MS }));
    for (let i = 1; i <= DOCK_MOVE_FRAMES; i += 1) {
      drawFrame();
      during?.(i / DOCK_MOVE_FRAMES);
    }
    settle();
  };
  if (dock) moveDock(true);

  const pointer = (type: "pointerDown" | "pointerUp" | "pointerMove", at: { x: number; y: number }) =>
    act(() => void fireEvent[type](canvas, { clientX: canvasBox.x + at.x, clientY: canvasBox.y + at.y, pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, buttons: type === "pointerDown" ? 1 : 0 }));
  const pressAt = (at: { x: number; y: number }) => {
    pointer("pointerDown", at);
    pointer("pointerUp", at);
  };

  /** The free map's point furthest from every line and mark, in canvas px. */
  const barestGround = () => {
    const { minX, minY, maxX, maxY } = dial().freeRect;
    const along = (a: number, control: number, b: number, t: number) => (1 - t) ** 2 * a + 2 * (1 - t) * t * control + t ** 2 * b;
    const marks = [
      ...probe().edges().flatMap((e) => Array.from({ length: 21 }, (_, i) => ({ x: along(e.ax, e.controlX, e.bx, i / 20), y: along(e.ay, e.controlY, e.by, i / 20), radius: 0 }))),
      ...probe().nodes().filter((n) => !n.hidden),
    ];
    let best = { x: 0, y: 0, clear: 0 };
    for (let x = minX + 12; x <= maxX - 12; x += 16) {
      for (let y = minY + 12; y <= maxY - 12; y += 16) {
        // A point is dropped at its first mark nearer than the best point's: most need a few marks of thousands.
        let clear = Infinity;
        for (const m of marks) {
          clear = Math.min(clear, Math.hypot(m.x - x, m.y - y) - m.radius);
          if (clear <= best.clear) break;
        }
        if (clear > best.clear && probe().nodeAt!(x, y) === null) best = { x, y, clear };
      }
    }
    return best;
  };

  return {
    folder,
    probe, dial, dome, settle, drawFrame, now: clock.now, pressAt,
    /** The middle of the canvas, in window coordinates. */
    middle: { x: canvasBox.x + canvasBox.width / 2, y: canvasBox.y + canvasBox.height / 2 },
    /** Plays the gesture kit's traces on the map. */
    stage: () => takeSimulatedStage({ canvas, clock, readPose: readAtlasMapPose }),
    /** Presses the View menu's replay row, which starts a replay or stops the running one. */
    pressReplay: () => set({ replays: state.replays + 1 }),
    /** Whether the map told the page a replay runs. */
    replaying: () => replaying,
    /** How many replays began since the map was opened, the first settle included. */
    replayStarts: () => replayStarts,
    /** Calls the map has made on its canvas since the last read. */
    paintCalls: paint.take,
    key: (key: string) => act(() => void fireEvent.keyDown(canvas, { key })),
    /** Goes to another screen, where the map is not mounted, does `meanwhile` there, and comes back; returns what `take` read, the camera unless given, in each frame from the first that drew the map until it rests. */
    awayAndBack: async <T = CameraSample,>(meanwhile: () => void = () => {}, take: () => T = takeCamera as () => T): Promise<T[]> => {
      away = true;
      view.rerender(host());
      meanwhile();
      away = false;
      view.rerender(host());
      canvas = view.getByTestId("ontology-map-canvas") as HTMLCanvasElement;
      await drawFirstWorld();
      return [take(), ...record(take, () => {})];
    },
    /** A row of the concept panel is pointed at, or left with null. */
    pointAtRow: (id: string | null) => {
      panelHover.current = id;
      requestOntologyMapFrame();
    },
    /** The pointer leaves the map for the page round it. */
    leave: () => act(() => void fireEvent.pointerLeave(canvas, { pointerId: 1, pointerType: "mouse", isPrimary: true })),
    selected: () => state.selected,
    /** The first of `ids` the last frame drew inside the canvas. */
    inView: (ids: readonly string[]) => ids.find((id) => dial().discs.some((d) => d.id === id && d.x > 0 && d.y > 0 && d.x < canvasBox.width && d.y < canvasBox.height)),
    hover: (at: { x: number; y: number }) => pointer("pointerMove", at),
    /** Each domain's star: itself, its members and every element either holds. */
    starOf: (domainId: string) => {
      const cluster = dial().clusters.find((c) => c.domainId === domainId)!;
      const of = new Set([domainId, ...cluster.capabilityIds]);
      return new Set([...of, ...graph.edges.filter((e) => e.kind === "contains" && of.has(e.source) && e.target.startsWith("element:")).map((e) => e.target)]);
    },
    /** Presses a concept where the last frame drew it. */
    press: (id: string) => {
      const at = neural ? probe().nodes().find((n) => n.id === id && !n.hidden) : dial().discs.find((d) => d.id === id);
      if (!at) throw new Error(`${id} is not drawn to press`);
      pressAt(at);
      if (state.selected !== id) throw new Error(`the press on ${id} selected ${state.selected}`);
    },
    /** The cursor the canvas names under the pointer. */
    cursorAt: (at: { x: number; y: number }) => {
      pointer("pointerMove", at);
      return canvas.style.cursor;
    },
    /** Bare map inside Neural's grip, or outside it, nearest the grip's middle, in canvas px. */
    gripGround: (zone: "grab" | "move") => {
      const { grip } = dome()!;
      const marks = probe().nodes().filter((n) => !n.hidden);
      const under = around(state).boxes.filter((b) => b.takesPointer).map((b) => b.box).concat(around(state).boxes.flatMap((b) => b.controls));
      const ground: { x: number; y: number; reach: number }[] = [];
      for (let y = 24; y < canvasBox.height - 24; y += 12) {
        for (let x = 24; x < canvasBox.width - 24; x += 12) {
          const reach = Math.hypot((x - grip.x) / grip.halfWidth, (y - grip.y) / grip.halfHeight);
          // A press on the edge itself is either's, as the dome is drawn a hair larger or smaller.
          const offEdge = Math.abs(reach - 1) * Math.min(grip.halfWidth, grip.halfHeight) >= GRIP_EDGE_PX;
          if (offEdge && reach < 1 === (zone === "grab")) ground.push({ x, y, reach });
        }
      }
      // Asked from the middle outwards and no further than the answer: each question tests every concept.
      const at = ground.sort((a, b) => a.reach - b.reach).find(({ x, y }) =>
        !under.some((b) => x + canvasBox.x >= b.x && x + canvasBox.x <= b.x + b.width && y >= b.y - canvasBox.y && y <= b.y + b.height - canvasBox.y)
        && !marks.some((n) => Math.hypot(n.x - x, n.y - y) < n.radius + 12)
        && probe().nodeAt!(x, y) === null);
      if (!at) throw new Error(`Neural leaves no bare map where a press would ${zone}`);
      return at;
    },
    /** A point of the canvas in window coordinates, where the hand plays a trace. */
    onPage: ({ x, y }: { x: number; y: number }) => ({ x: canvasBox.x + x, y: canvasBox.y + y }),
    /** The free map's barest ground, in window coordinates, where a drag starts. */
    bareGround: () => {
      const { x, y } = barestGround();
      return { x: canvasBox.x + x, y: canvasBox.y + y };
    },
    /** Presses the free map's barest ground, which clears the selection. */
    pressGround: () => {
      const bare = barestGround();
      pressAt(bare);
      if (state.selected !== null) throw new Error(`the press on bare ground at ${bare.x},${bare.y} left ${state.selected} selected`);
    },
    /** What the page does on Escape with nothing open above the map: it clears the selection. */
    deselect: () => set({ selected: null }),
    moveDock,
    /**
     * Takes the window to a size no record holds, as its edge is dragged: what stands past the canvas's
     * middle keeps its distance from the far edge, as the page anchors it.
     */
    resizeWindow: (by: { x: number; y: number }) => {
      grown = { x: grown.x + by.x, y: grown.y + by.y };
      canvasBox = around(state).canvas;
      set({});
      boxesChanged();
    },
    /** Folds the index away, which leaves the whole canvas free. */
    foldIndex: () => {
      indexFolded = true;
      set({});
      settle();
    },
    canvasWidth: () => canvasBox.width,
    /** The width of the map no dock stands over. */
    openWidth: () => canvasBox.width - Math.max(0, ...around(state).boxes.flatMap(({ roles, box }) => ("data-talk-room" in roles ? [canvasBox.x + canvasBox.width - box.x] : []))),
    /** What covers the map now, as boxes of the canvas: each panel out to the canvas edge it stands at, the key, the camera line and the toolbar's controls. Moru says he covers nothing. */
    covers: () => around(state).boxes.filter(({ roles }) => roles["data-topology-camera-obstacle"] !== "none").flatMap(({ roles, box, controls, testId }) => {
      const panel = "data-topology-camera-obstacle" in roles;
      return (controls.length > 0 ? controls : [box]).map((b) => {
        const minX = b.x - canvasBox.x;
        const maxX = minX + b.width;
        const left = minX + maxX < canvasBox.width;
        return { what: testId ?? Object.keys(roles)[0] ?? "a control", box: { minX: panel && left ? 0 : minX, maxX: panel && !left ? canvasBox.width : maxX, minY: b.y - canvasBox.y, maxY: b.y - canvasBox.y + b.height } };
      });
    }),
    /** Samples the marks and names in `keep` on every frame from three before `press`, which may draw frames of its own, until the map rests. */
    recordStar: (keep: ReadonlySet<string>, press: (draw: (frames: number) => void) => void, msOf?: (frame: number) => number): { samples: Sample[]; pressAt: number } => {
      let pressAt = 0;
      const samples = record(() => sampleOf(clock.now(), dial(), canvasBox, keep), () => {
        for (let i = 0; i < 3; i += 1) drawFrame();
        // The press lands between two frames, where a browser delivers it.
        pressAt = clock.now() + 1;
        press((frames) => { for (let i = 0; i < frames; i += 1) drawFrame(); });
      }, msOf);
      return { samples, pressAt };
    },
    /** Samples the camera on every frame from before `act` until the map rests. */
    recordCamera: (act: () => void): CameraSample[] => record(takeCamera, () => {
      drawFrame();
      act();
    }),
    close: () => view.unmount(),
  };
}

