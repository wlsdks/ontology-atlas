import { act, render } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { vi } from "vitest";

import { askLayoutProgramSync } from "../../../scripts/design/look/layout-program.mjs";
import { armMapLayoutMorph } from "@/shared/lib/map-canvas/map-layout-morph-store";
import { writeHexRelief, writeMapView } from "@/shared/lib/preferences/map-view-preferences";
import { useTopologyPreferences } from "@/views/home/model/use-topology-preferences";
import { TopologyMapRenderer, type TopologyMapRendererProps } from "@/views/home/ui/map-surfaces/TopologyMapRenderer";
import { useMapModel } from "@/widgets/ontology-map";

import messages from "../../../messages/en.json";
import chromeRecord from "../../fixtures/map-vault/flat-map-chrome.json";
import hexChromeRecord from "../../fixtures/map-vault/hex-board-chrome.json";
import { readAtlasMapPose, readHexBoardPose } from "../../e2e/gesture-kit/map-pose";
import type { AtlasMapProbe } from "../../e2e/atlas-map-probe";
import { FixedLocalVault } from "../fixed-local-vault";
import type { FROZEN_GRAPH } from "./frozen-graph";
import { silentContext } from "./silent-canvas";
import { DIAL_LABELS } from "./simulated-map";
import { Chrome, standInForPage, type Box, type ChromeBoxes, type Lanes } from "./stand-in-page";
import type { MorphProbe, SwitchFrame } from "./view-switch-judge";

/**
 * The page's own switch between Flat and Hex (`TopologyMapRenderer`) on the stopped clock: both maps,
 * the overlay that carries the concepts across, the prediction of where they land and the Rust layouts
 * are real. Each frame records the marks and the picture the overlay put on its canvas.
 */

const MAP = chromeRecord["1512x949 dock closed"].rest as unknown as { canvas: Box; lanes: Lanes; boxes: ChromeBoxes };
const [FOOTER, TOGGLES, LEGEND] = hexChromeRecord["1512x982"].topDown.footer as [Box, Box, Box];

const MODEL_VIEW = 6;
const LONGEST_SWITCH_FRAMES = 400;
/** Past the incoming view's last timer, so a view that moves after it was handed over is seen. */
const FRAMES_AFTER = 40;

const nothing = () => {};

/** A path that keeps the middle of each shape traced on it. */
class RecordedPath {
  readonly centres: [number, number][] = [];
  private corners: [number, number][] = [];
  moveTo() { this.corners = []; }
  lineTo(x: number, y: number) { this.corners.push([x, y]); }
  arc(x: number, y: number) { this.centres.push([x, y]); }
  rect(x: number, y: number, width: number, height: number) { this.centres.push([x + width / 2, y + height / 2]); }
  closePath() { this.centres.push([0, 1].map((axis) => this.corners.reduce((sum, at) => sum + at[axis]!, 0) / this.corners.length) as [number, number]); }
}

export type View = "flat" | "hex";
/** Each folder opened has its own name, so what the map remembers of one is never another's. */
let opened = 0;

/**
 * Opens `graph` on `from`, settled. The page keeps the last layouts it was answered for a picture, so a
 * test that holds, counts or refuses layouts opens a graph no test before it did.
 */
export async function openSimulatedSwitch({ graph, from, relief = false, reducedMotion = false, selected = null }: { graph: typeof FROZEN_GRAPH; from: View; relief?: boolean; reducedMotion?: boolean; selected?: string | null }) {
  let gate: Promise<void> | null = null;
  let openGate = nothing;
  let refused = false;
  let asked = 0;
  let painted: { centres: [number, number][]; picture: number } = { centres: [], picture: 0 };
  const onOverlay = () => {
    const context = silentContext();
    context.fill = ((path?: unknown) => { if (path instanceof RecordedPath) painted.centres.push(...path.centres); }) as typeof context.fill;
    const wipe = () => { painted = { centres: [], picture: 0 }; };
    context.fillRect = wipe;
    context.clearRect = wipe;
    // Two pictures drawn one over the other cover what the second leaves open.
    context.drawImage = (() => { painted.picture = 1 - (1 - painted.picture) * (1 - context.globalAlpha); }) as typeof context.drawImage;
    return context;
  };
  vi.stubGlobal("Path2D", RecordedPath);
  writeMapView(from);
  writeHexRelief(relief);
  let canvas = MAP.canvas;
  const { clock } = standInForPage({
    boxOf: (element) => {
      if (element.matches("[data-testid='hex-board-footer']")) return FOOTER;
      if (element.matches("[data-testid='hex-board-footer'] > :first-child")) return TOGGLES;
      if (element.matches("[data-testid='hex-board-legend']")) return LEGEND;
      return element.matches("canvas, [data-testid='topology-map-view'], [data-testid='hex-board-map'], [data-testid='ontology-map']") ? canvas : null;
    },
    lanes: () => MAP.lanes,
    reducedMotion,
    context: (element) => (element.dataset.testid === "map-layout-morph" ? onOverlay() : silentContext()),
    layOut: async (body) => {
      if (body[0] !== MODEL_VIEW) {
        asked += 1;
        await gate;
        // As the app's command refuses a layout it cut off: with the bare code.
        if (refused) throw "cancelled";
      }
      return askLayoutProgramSync(body);
    },
  });

  let folder = { name: `switch-folder-${(opened += 1)}`, graph };
  // The first pick of Hex fetches its screen, in real time the stopped clock does not see.
  await import("@/views/home/ui/map-surfaces/TopologyHexBoardSurface");
  function Page({ chosen, name: vaultIdentity, graph }: { chosen: string | null } & typeof folder) {
    const props = {
      localGraphRoot: null, mapEntryTicket: null, expandAllActive: false, mapAssemblesOnOpen: false, combinedFitToken: 0, growthReplayToken: 0,
      setGrowthReplaying: nothing, topologyRelayoutToken: 0, setTopologyVisibleCount: nothing, footprintVisitedIds: NO_IDS,
      footprintLensActiveRef: { current: false }, footprintBrushNodeIdRef: { current: null }, ontologySearchOpen: false,
      topologyInspectorState: { nodePanelMounted: false },
      topologyRouteControls: { expandedParentSet: NO_SET, handleToggleCluster: nothing, handleEnterRealm: nothing },
      topologyNavigationActions: { handleClose: nothing, handleSelect: nothing },
      mapRelationCaptions: null,
      topologyGraphProjection: { ontologyMapGraph: graph, mapModel: useMapModel(graph.nodes, graph.edges), canvasSelectedSlug: chosen, resolvedRealmSlug: null },
      topologyPreferences: useTopologyPreferences(),
      topologyVaultReadModel: { deeplinkSourceReady: true, vaultIdentity, spotlightFitToken: 0, selectedOntologyNode: null, ontologyInsight: null, vault: { partialTotal: 0 } },
      topologyAuthoring: { createNodeOpen: false, canCreateNode: false, setHoverEdge: nothing, setSelectedEdge: nothing, handleHoverEdge: nothing, selectedEdge: null, mapRelationPreview: null, setMeaningEditorState: nothing, agentFocusNodeId: null, handleHoverCluster: nothing },
      topologySceneControls: { handleExpandRequest: nothing, handleMapFrameDrawn: nothing, handleTopologyGraphStatsChange: nothing, mapLensIds: null, mapLensKind: null, pathLensEdgeIds: null, pathExpandedParents: null, allExpandedParentIds: NO_SET, realmCaption: null, clusterBarLabels: null, dialLabels: DIAL_LABELS },
      topologyCanvasFocus: { setFullDetailSlug: nothing, handleContextMenuNode: nothing, panelHoverNodeIdRef: { current: null } },
      topologyExplorationLenses: { constellationFitToken: 0, routedConstellation: null, spotlightExpandedParents: null },
      topologyIndexPresentation: { renderedIndexState: "expanded" },
      topologyCreateIntent: { openCreateNode: nothing },
      impactLensActive: false, selectionReframeToken: 0,
    };
    return <TopologyMapRenderer {...(props as unknown as TopologyMapRendererProps)} />;
  }
  const host = (mapShown: boolean) => (
    <IntlProvider locale="en" messages={messages}>
      <FixedLocalVault vault={NO_VAULT}>{mapShown ? <Page chosen={selected} {...folder} /> : null}</FixedLocalVault>
      <Chrome boxes={MAP.boxes} />
    </IntlProvider>
  );
  const view = render(host(true));
  const probe = () => (window as unknown as { __atlasMapMorph: MorphProbe }).__atlasMapMorph;
  const map = () => (window as unknown as { __atlasMap: AtlasMapProbe }).__atlasMap;
  const overlay = () => view.queryByTestId("map-layout-morph") as HTMLCanvasElement | null;

  /** The view under the overlay as its last frame drew it, or null while it has drawn none. */
  const viewUnder = (): SwitchFrame["under"] => {
    const board = view.queryByTestId("hex-board-map")?.querySelector("canvas");
    const drawn = board ? board.dataset.frame !== undefined : view.queryByTestId("ontology-map-canvas") !== null && map()?.dial?.()?.owns === true;
    if (!drawn) return null;
    const { x, y, scale, nodes } = (board ? readHexBoardPose : readAtlasMapPose)()!;
    const arrived = !board || (JSON.parse(board.dataset.frame!) as { arrived: boolean }).arrived;
    return { view: board ? "hex" : "flat", pose: `${x.toFixed(2)},${y.toFixed(2)},${scale.toFixed(4)}`, arrived, at: nodes };
  };
  const frames: SwitchFrame[] = [];
  /** Everything asked of Rust so far is answered; no frame is drawn. */
  const answers = () => act(() => new Promise<void>((resolve) => setImmediate(resolve)));
  const drawFrame = async (ms?: number) => {
    act(() => clock.drawFrame(ms));
    await answers();
    const live = probe().live();
    const shown = overlay();
    frames.push({
      at: clock.now(), phase: live?.phase ?? null, elapsedMs: live?.elapsedMs ?? 0,
      overlay: shown ? { opacity: Number(shown.style.opacity || 1), centres: painted.centres, picture: painted.picture } : null,
      marks: live?.phase === "travel" ? probe().marks() : [],
      under: viewUnder(),
    });
  };
  /** Draws until `done`, or fails naming what never came. */
  const drawUntil = async (done: () => boolean, what: string) => {
    for (let i = 0; i < LONGEST_SWITCH_FRAMES; i += 1) {
      if (done()) return;
      await drawFrame();
    }
    throw new Error(`the simulated page never came to ${what}`);
  };
  const settle = async () => {
    await drawUntil(() => overlay() === null && viewUnder() !== null, "a drawn view with no overlay");
    for (let i = 0; i < FRAMES_AFTER; i += 1) await drawFrame();
  };
  await settle();

  return {
    probe, drawFrame, drawUntil, settle, overlay, viewUnder, answers, now: clock.now,
    byTestId: view.queryByTestId, close: () => view.unmount(),
    /** Picks `to` as the View menu does, between two frames, and gives the frames drawn since. */
    pick: (to: View) => { frames.length = 0; act(() => { armMapLayoutMorph(); writeMapView(to); }); return frames; },
    /** Another window, or Settings, changes the view: nobody picked it here. */
    changeElsewhere: (to: View) => { frames.length = 0; act(() => writeMapView(to)); return frames; },
    /** The commit blocks the page for `ms`: its time passes and no frame is drawn. */
    stall: (ms: number) => act(() => clock.pass(ms)),
    layoutsAsked: () => asked,
    holdLayouts: () => { gate = new Promise((resolve) => { openGate = resolve; }); },
    releaseLayouts: () => { gate = null; openGate(); },
    refuseLayouts: (on: boolean) => { refused = on; },
    resize: () => { canvas = { ...canvas, width: canvas.width - 80 }; act(() => void window.dispatchEvent(new Event("resize"))); },
    /** The person opens another folder, and the map stays on the view it is on. */
    openFolder: (next: typeof FROZEN_GRAPH) => { folder = { name: `switch-folder-${(opened += 1)}`, graph: next }; view.rerender(host(true)); },
    /** The person leaves the map, or comes back to it. */
    showMap: (shown: boolean) => view.rerender(host(shown)),
  };
}

/** The page reads its folder's evidence and progress from the vault; none is open, so neither answers. */
const NO_VAULT = {};
const NO_IDS: string[] = [];
const NO_SET: ReadonlySet<string> = new Set();
