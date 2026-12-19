import { act, fireEvent, render } from "@testing-library/react";
import type { Ref } from "react";
import { createTranslator } from "use-intl";
import { vi } from "vitest";

import type { KnowledgeGraphEdge, KnowledgeGraphNode } from "@/entities/knowledge-graph";
import { OntologyMap, refreshIndexDependentTokens, type DialLabels } from "@/widgets/ontology-map";
import { clearOntologyMapTokensCache } from "@/widgets/ontology-map/tokens/read-map-tokens";
import { buildOntologyMapGraph } from "@/views/home/lib/map-canvas/map-adapter";

import messages from "../../../messages/en.json";
import chromeRecord from "../../fixtures/map-vault/flat-map-chrome.json";
import frozenVault from "../../fixtures/map-vault/dogfood-graph.json";
import type { AtlasMapProbe } from "../../e2e/atlas-map-probe";
import { askLayoutProgramSync } from "../../../scripts/design/look/layout-program.mjs";
import type { DialProbe } from "../../../src/widgets/ontology-map/dial/dial-shapes";
import { productCssNames, productCssValue } from "./product-css";
import { silentContext } from "./silent-canvas";
import { stopClock } from "./simulated-clock";
import type { CameraSample } from "./camera-motion-judge";
import { sampleOf, type Sample } from "./star-motion-judge";

/**
 * The app's Flat map with everything between a press and a painted frame real: the component, its
 * pointer handlers, the camera, the physics, the Rust layout, the attention and the paint. Only what
 * a browser supplies is stood in for: the clock is stepped a frame at a time (`simulated-clock.ts`),
 * the canvas draws nothing and measures with the recorded widths of the app's font, and the chrome
 * round the map stands where `flat-map-surroundings.probe.ts` found it in the running app.
 */

type Box = { x: number; y: number; width: number; height: number };
type ChromeState = { canvas: Box; lanes: Record<"left" | "right" | "top" | "bottom", number>; boxes: { roles: Record<string, string>; box: Box; takesPointer: boolean; controls: Box[] }[] };
type Around = Record<"rest" | "domain" | "capability", ChromeState>;
const CHROME = chromeRecord as unknown as Record<string, Around>;
export type Room = "1410x840" | "1280x800";

const GRAPH = buildOntologyMapGraph(
  frozenVault.nodes as unknown as KnowledgeGraphNode[],
  frozenVault.edges.map((e) => ({ ...e, id: `${e.from}--${e.type}-->|${e.to}`, evidenceIds: [], lastApprovedBy: "" })) as unknown as KnowledgeGraphEdge[],
);

const tDial = createTranslator({ locale: "en", messages, namespace: "mapDial" });
const LABELS: DialLabels = {
  units: (capabilities, elements) => tDial("units", { capabilities, elements }),
  stale: (count) => tDial("stale", { count }),
  orphans: (count) => tDial("orphans", { count }),
  more: (count) => tDial("more", { count }),
  moreMembers: (count) => tDial("moreMembers", { count }),
  lessMembers: (count) => tDial("lessMembers", { count }),
  connectionCount: (count) => tDial("connectionCount", { count }),
  ring: (min, max) => (max === null ? tDial("ringAtLeast", { min }) : min === 0 ? tDial("ringAtMostOne") : tDial("ringBetween", { min, max })),
  reading: (read, total) => tDial("reading", { read, total }),
  settling: () => tDial("settling"),
  linksShown: (shown, total) => tDial("linksShown", { shown, total }),
  noDomain: (count) => tDial("noDomain", { count }),
  reachNeeds: (count) => tDial("reachNeeds", { count }),
  reachNeededBy: (count) => tDial("reachNeededBy", { count }),
  reachNone: () => tDial("reachNone"),
};

/** Consecutive frames with the camera and every attention motion at rest that make the map still, as `settle.ts` counts them. */
const STILL_FRAMES = 8;
/** A hang detector: no motion of the map lasts ten seconds. */
const LONGEST_MOTION_FRAMES = 600;

/** The agent dock's glide, in frames, easing out. */
const DOCK_GLIDE_FRAMES = 18;

const boxOf = new WeakMap<Element, Box>();
const standAt = (box: Box): Ref<HTMLDivElement> => (element) => { if (element) boxOf.set(element, box); };
const NO_BOX: Box = { x: 0, y: 0, width: 0, height: 0 };
const rectOf = ({ x, y, width, height }: Box) => ({ x, y, width, height, left: x, top: y, right: x + width, bottom: y + height, toJSON: () => null }) as DOMRect;

/** The chrome of one state as elements the map's own measuring reads: their roles, boxes and which take the pointer. */
function Chrome({ around }: { around: ChromeState }) {
  return around.boxes.map(({ roles, box, takesPointer, controls }, i) => (
    <div key={i} ref={standAt(box)} {...roles} style={{ pointerEvents: takesPointer ? "auto" : "none" }}>
      {controls.map((control, c) => <span key={c} ref={standAt(control)} style={{ pointerEvents: "auto" }} />)}
    </div>
  ));
}

/** The map remembers the poses of the folder it last drew (`flat-graph/scene.ts`), so each opening is its own folder, as each page load is a fresh one. */
let opened = 0;

type HostState = { selected: string | null; dock: boolean; fits: number };
const kindOf = (id: string | null) => (id === null ? "rest" : id.startsWith("domain:") ? "domain" : "capability");

/** The map as `HomePage` mounts it on Flat, beside the chrome of the state it is in. */
function Host({ state, folder, around, onSelect }: { state: HostState; folder: string; around: ChromeState; onSelect: (id: string | null) => void }) {
  return (
    <>
      <div data-map-box=""><OntologyMap
        nodes={GRAPH.nodes} edges={GRAPH.edges} dialLabels={LABELS} focus={{ selectedSlug: state.selected }}
        dataSourceKey={folder} assembleOnOpen={false} fitViewToken={state.fits} relayoutToken={0} canvasLabel="Map"
        onSelect={onSelect} onPaneClick={() => onSelect(null)} detailPanelVisible={state.selected !== null}
      /></div>
      <Chrome around={around} />
    </>
  );
}

export type SimulatedMap = Awaited<ReturnType<typeof openSimulatedMap>>;

/** Opens the frozen vault on Flat in a window of `room`, settled, as a returning person finds it. */
export async function openSimulatedMap({ room, dock = false, reducedMotion = false }: { room: Room; dock?: boolean; reducedMotion?: boolean }) {
  const around = ({ selected, dock: docked }: HostState): ChromeState => {
    const places = CHROME[`${room} dock ${docked ? "open" : "closed"}`];
    if (!places) throw new Error(`flat-map-chrome.json holds no ${room} window with the dock ${docked ? "open" : "closed"}: record it`);
    return places[kindOf(selected)];
  };
  let state: HostState = { selected: null, dock: false, fits: 0 };
  let canvasBox = around(state).canvas;

  const clock = stopClock();
  const root = document.documentElement;
  for (const name of productCssNames()) root.style.setProperty(name, productCssValue(name));
  const setLanes = () => { for (const [side, px] of Object.entries(around(state).lanes)) root.style.setProperty(`--map-safe-inset-${side}`, String(px)); };
  setLanes();
  clearOntologyMapTokensCache();
  window.history.replaceState(null, "", "/en/topology/?e2e=1");
  vi.stubGlobal("isTauri", true);
  vi.stubGlobal("__TAURI_INTERNALS__", {
    invoke: async (command: string, body: Uint8Array) => {
      if (command !== "open_vault_layout") throw new Error(`the simulated map answers no ${command}`);
      return askLayoutProgramSync(body).buffer;
    },
  });
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: reducedMotion && query.includes("reduced-motion"), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(((kind: string) => (kind === "2d" ? silentContext() : null)) as never);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function boxed(this: Element) {
    return rectOf(this.closest("[data-map-box]") ? canvasBox : boxOf.get(this) ?? NO_BOX);
  });
  const sizeObservers = new Set<{ told: boolean; report: () => void }>();
  vi.stubGlobal("ResizeObserver", class {
    private readonly entry: { told: boolean; report: () => void };
    constructor(callback: () => void) { this.entry = { told: true, report: callback }; }
    observe() { this.entry.told = false; sizeObservers.add(this.entry); }
    unobserve() {}
    disconnect() { sizeObservers.delete(this.entry); }
  });
  clock.afterEachFrame(() => {
    for (const entry of sizeObservers) if (!entry.told) { entry.told = true; entry.report(); }
  });

  const folder = `folder-${(opened += 1)}`;
  const host = () => <Host state={state} folder={folder} around={around(state)} onSelect={(selected) => show({ selected })} />;
  const view = render(host());
  function show(next: Partial<HostState>): void {
    state = { ...state, ...next };
    view.rerender(host());
  }
  const canvas = view.getByTestId("ontology-map-canvas") as HTMLCanvasElement;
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

  /** Draws until the camera and the attention motion hold still; frame `i` lasts `msOf(i)`. */
  const settle = (msOf: (frame: number) => number | undefined = () => undefined): void => {
    let still = 0;
    let was = "";
    for (let i = 0; i < LONGEST_MOTION_FRAMES; i += 1) {
      drawFrame(msOf(i));
      const { x, y, scale, width } = probe().camera()!;
      const target = probe().cameraTarget!()!;
      const arrived = Math.hypot(x - target.x, y - target.y) < 0.5 && Math.abs(scale - target.scale) < 1e-4;
      const at = `${x.toFixed(1)} ${y.toFixed(1)} ${scale.toFixed(4)} ${width}`;
      still = arrived && probe().dialMotionSettled!() && at === was ? still + 1 : 0;
      was = at;
      if (still >= STILL_FRAMES) return;
    }
    throw new Error("the simulated map never came to rest");
  };

  // The layout answers through promises; frames are drawn between them until the first world is drawn.
  for (let i = 0; i < 200 && dial().owns !== true; i += 1) {
    await act(() => new Promise<void>((resolve) => setImmediate(resolve)));
    drawFrame();
  }
  if (!dial().owns) throw new Error("the simulated map never drew its first world");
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
  /** The map's box takes a new width, as a frame of the dock's glide gives it; the map hears of it after that frame. */
  const resizeCanvas = (width: number) => {
    canvasBox = { ...canvasBox, width };
    for (const entry of sizeObservers) entry.told = false;
  };
  /** Opens or closes the agent dock, the map's width gliding to its new room, and draws until the map rests; `during` runs in each glide frame with the share of the width handed over. */
  const moveDock = (open: boolean, during?: (share: number) => void) => {
    const from = canvasBox.width;
    // The page refits the overview as the dock's close brings its index back, but never under a selection.
    set({ dock: open, fits: state.fits + (!open && state.selected === null ? 1 : 0) });
    const to = around(state).canvas.width;
    for (let i = 1; i <= DOCK_GLIDE_FRAMES; i += 1) {
      const share = 1 - (1 - i / DOCK_GLIDE_FRAMES) ** 3;
      drawFrame();
      resizeCanvas(from + (to - from) * share);
      during?.(share);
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

  return {
    probe, dial, settle, drawFrame, now: clock.now, pressAt,
    selected: () => state.selected,
    /** The first of `ids` the last frame drew inside the canvas. */
    inView: (ids: readonly string[]) => ids.find((id) => dial().discs.some((d) => d.id === id && d.x > 0 && d.y > 0 && d.x < canvasBox.width && d.y < canvasBox.height)),
    hover: (at: { x: number; y: number }) => pointer("pointerMove", at),
    /** Each domain's star: itself, its members and every element either holds. */
    starOf: (domainId: string) => {
      const cluster = dial().clusters.find((c) => c.domainId === domainId)!;
      const of = new Set([domainId, ...cluster.capabilityIds]);
      return new Set([...of, ...GRAPH.edges.filter((e) => e.kind === "contains" && of.has(e.source) && e.target.startsWith("element:")).map((e) => e.target)]);
    },
    /** Presses a concept where the last frame drew it. */
    press: (id: string) => {
      const at = dial().discs.find((d) => d.id === id);
      if (!at) throw new Error(`${id} is not drawn to press`);
      pressAt(at);
      if (state.selected !== id) throw new Error(`the press on ${id} selected ${state.selected}`);
    },
    /** Presses the free map's barest ground, far from every line and mark, which clears the selection. */
    pressGround: () => {
      const { minX, minY, maxX, maxY } = dial().freeRect;
      const along = (a: number, control: number, b: number, t: number) => (1 - t) ** 2 * a + 2 * (1 - t) * t * control + t ** 2 * b;
      const marks = [
        ...probe().edges().flatMap((e) => Array.from({ length: 21 }, (_, i) => ({ x: along(e.ax, e.controlX, e.bx, i / 20), y: along(e.ay, e.controlY, e.by, i / 20), radius: 0 }))),
        ...probe().nodes().filter((n) => !n.hidden),
      ];
      let best = { x: 0, y: 0, clear: 0 };
      for (let x = minX + 12; x <= maxX - 12; x += 16) {
        for (let y = minY + 12; y <= maxY - 12; y += 16) {
          const clear = Math.min(...marks.map((m) => Math.hypot(m.x - x, m.y - y) - m.radius));
          if (clear > best.clear && probe().nodeAt!(x, y) === null) best = { x, y, clear };
        }
      }
      pressAt(best);
      if (state.selected !== null) throw new Error(`the press on bare ground at ${best.x},${best.y} left ${state.selected} selected`);
    },
    /** What the page does on Escape with nothing open above the map: it clears the selection. */
    deselect: () => set({ selected: null }),
    moveDock,
    canvasWidth: () => canvasBox.width,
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
    recordCamera: (act: () => void): CameraSample[] => record(() => {
      const { x, y, scale } = probe().camera()!;
      return { t: clock.now(), zoom: scale, x, y };
    }, () => {
      drawFrame();
      act();
    }),
    close: () => view.unmount(),
  };
}

