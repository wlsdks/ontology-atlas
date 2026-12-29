import { act, fireEvent, render } from "@testing-library/react";
import { createTranslator } from "use-intl";

import { OntologyHexBoardMap, type HexBoardLabels } from "@/widgets/ontology-map";

import messages from "../../../messages/en.json";
import chromeRecord from "../../fixtures/map-vault/hex-board-chrome.json";
import { readHexBoardPose, readHexCameraPose } from "../../e2e/gesture-kit/map-pose";
import type { Face, Point } from "./hex-board-judge";
import type { FROZEN_GRAPH } from "./frozen-graph";
import { silentContext } from "./silent-canvas";
import { takeSimulatedStage } from "./simulated-stage";
import { Chrome, standInForPage, type Box, type ChromeBoxes, type Lanes } from "./stand-in-page";

/**
 * The app's Hex board with everything between a hand and a painted frame real: the component, its
 * pointer and wheel handlers, the camera, the tilt, the Rust layout and the paint. What a browser
 * supplies is stood in for (`stand-in-page.tsx`); the chrome and the board's own footer stand where
 * `flat-map-surroundings.probe.ts` found them in the running app.
 */

type BoardChrome = { canvas: Box; lanes: Lanes; boxes: ChromeBoxes; footer: Box[] };
const CHROME = (chromeRecord as unknown as Record<string, Record<"topDown" | "relief", BoardChrome>>)["1512x982"]!;

const t = createTranslator({ locale: "en", messages, namespace: "topology.hexBoard" });
const tRelief = createTranslator({ locale: "en", messages, namespace: "mapRelief" });
const LABELS: HexBoardLabels = {
  staleOnly: t("staleOnly"),
  regionsOnly: t("regionsOnly"),
  widened: t("widened"),
  tooltip: ({ name, needs, users, elements }) => `${name} · ${t("tooltipFacts", { needs, users, elements })}`,
  domainMeta: ({ capabilities, elements }) => t("domainMeta", { capabilities, elements }),
  domainStale: () => null,
  projectMeta: () => null,
  relief: tRelief("toggle"),
  tileTrust: () => t("trustUnchecked"),
  dependents: (count) => tRelief("dependents", { count }),
  regionDependents: (count) => tRelief("regionDependents", { count }),
};

/** What the board says of the frame it last drew, on its canvas. */
export type DrawnBoard = { band: string; R: number; tiles: number; drawnTiles: number; slabs: boolean; arrived: boolean; offset: Point; focus: string | null };

/** Past the board's last timer: the chrome settles 450 ms after a selection clears, and the tile list is written 120 ms after the last frame. */
const REST_FRAMES = 40;
const LONGEST_MOTION_FRAMES = 600;
/** The board remembers what it has assembled and raised by folder, so each opening is its own, as each page load is a fresh one. */
let opened = 0;

type ReliefProbe = { state: () => { pitch: number; target: number; animating: boolean; frames: number; pivotY: number }; paintedFaces: () => Face[] };

/** Opens `graph` on the Hex board in a 1512 by 982 window and draws until it rests. */
export async function openSimulatedHexBoard({ graph, relief = false, reducedMotion = false }: { graph: typeof FROZEN_GRAPH; relief?: boolean; reducedMotion?: boolean }) {
  let state = { relief, selected: null as string | null };
  const around = () => CHROME[state.relief ? "relief" : "topDown"];
  let gradients = 0;
  const context = silentContext();
  for (const name of ["createLinearGradient", "createRadialGradient"] as const) {
    const make = context[name] as () => CanvasGradient;
    context[name] = () => {
      gradients += 1;
      return make();
    };
  }
  const { clock, boxReads } = standInForPage({
    boxOf: (element) => {
      if (element.matches("[data-testid='hex-board-map'], [data-testid='hex-board-map'] > canvas")) return around().canvas;
      const [footer, toggles, legend] = around().footer;
      if (element.matches("[data-testid='hex-board-footer']")) return footer!;
      if (element.matches("[data-testid='hex-board-footer'] > :first-child")) return toggles!;
      return element.matches("[data-legend]") ? legend! : null;
    },
    lanes: () => around().lanes,
    reducedMotion,
    context: () => context,
  });

  const folder = `hex-folder-${(opened += 1)}`;
  // The page hands the board the same maps and callbacks on every render.
  const nothingKnown = new Map<string, never>();
  const onSelect = (selected: string) => show({ selected });
  const onPaneClick = () => show({ selected: null });
  const onReliefChange = (on: boolean) => show({ relief: on });
  const legend = () => <div data-legend="" />;
  const host = () => (
    <>
      <OntologyHexBoardMap
        key={folder} arrivalKey={folder} nodes={graph.nodes} edges={graph.edges} selectedId={state.selected}
        evidence={nothingKnown} evidenceMeasured={false} staleFiles={nothingKnown} labels={LABELS} placement={null}
        reducedMotion={reducedMotion} relief={state.relief} onReliefChange={onReliefChange} onSelect={onSelect} onPaneClick={onPaneClick} legend={legend}
      />
      <Chrome boxes={around().boxes} />
    </>
  );
  const view = render(host());
  function show(next: Partial<typeof state>): void {
    state = { ...state, ...next };
    view.rerender(host());
  }
  let board = view.getByTestId("hex-board-map");
  let canvas = board.querySelector("canvas")!;
  const probe = window as unknown as { __atlasHexRelief: ReliefProbe };
  const drawFrame = (ms?: number) => act(() => clock.drawFrame(ms));
  const drawn = () => JSON.parse(canvas.dataset.frame ?? "{}") as DrawnBoard;
  /** Draws until the board has painted nothing new and said so for `REST_FRAMES` frames. */
  const settle = (): void => {
    let still = 0;
    let painted = -1;
    for (let i = 0; i < LONGEST_MOTION_FRAMES; i += 1) {
      drawFrame();
      const { frames, animating } = probe.__atlasHexRelief.state();
      still = frames === painted && !animating && board.dataset.hexReady === "true" ? still + 1 : 0;
      painted = frames;
      if (still >= REST_FRAMES) return;
    }
    throw new Error("the simulated Hex board never came to rest");
  };
  const drawFirstLayout = async () => {
    for (let i = 0; i < 400 && board.dataset.hexReady === undefined; i += 1) {
      await act(() => new Promise<void>((resolve) => setImmediate(resolve)));
      drawFrame();
    }
    if (board.dataset.hexReady === undefined) throw new Error("the simulated Hex board never drew its first layout");
  };
  await drawFirstLayout();
  settle();

  const { x: left, y: top } = around().canvas;
  const stageOver = (readPose: typeof readHexBoardPose) => takeSimulatedStage({ canvas, clock, readPose });
  return {
    board, drawFrame, settle, drawn, boxReads,
    byTestId: view.getByTestId,
    /** Presses one of the board's own buttons. */
    pressButton: (testId: string) => void fireEvent.click(view.getByTestId(testId)),
    relief: () => probe.__atlasHexRelief.state(),
    canvasSize: { width: around().canvas.width, height: around().canvas.height },
    /** Where the board's canvas starts in the window, past the rail, px. */
    left,
    top,
    /** The middle of the board, in window coordinates. */
    middle: { x: left + around().canvas.width / 2, y: top + around().canvas.height / 2 },
    /** Every tile's drawn centre is read on each frame; `cameraStage` reads the camera alone, for a board of thousands. */
    stage: () => stageOver(readHexBoardPose),
    cameraStage: () => stageOver(readHexCameraPose),
    /** The prisms of a frame drawn now, in the order painted. */
    faces: (): Face[] => {
      probe.__atlasHexRelief.paintedFaces();
      drawFrame();
      return probe.__atlasHexRelief.paintedFaces();
    },
    /** Whether nothing of the page stands over the board at a point of the canvas. */
    bareAt: ([x, y]: Point): boolean => {
      const { canvas: c, boxes, footer } = around();
      const over = (b: Box) => x + c.x >= b.x && x + c.x <= b.x + b.width && y + c.y >= b.y && y + c.y <= b.y + b.height;
      return x > 0 && y > 0 && x < c.width && y < c.height && ![...boxes.filter((b) => b.takesPointer).map((b) => b.box), ...boxes.flatMap((b) => b.controls), footer[1]!].some(over);
    },
    /** A click of the mouse at a point of the canvas; returns the concept the next frame draws as chosen. */
    clickAt: ([x, y]: Point): string | null => {
      const at = { clientX: left + x, clientY: top + y, pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0 };
      fireEvent.pointerDown(canvas, { ...at, buttons: 1 });
      fireEvent.pointerUp(canvas, { ...at, buttons: 0 });
      drawFrame();
      return drawn().focus;
    },
    hover: ([x, y]: Point) => void fireEvent.pointerMove(canvas, { clientX: left + x, clientY: top + y, pointerId: 1, pointerType: "mouse", isPrimary: true, buttons: 0 }),
    key: (key: string) => void fireEvent.keyDown(canvas, { key }),
    /** Gradients made since the last call. */
    gradientsMade: () => {
      const made = gradients;
      gradients = 0;
      return made;
    },
    /** Goes to another screen, where the board is not mounted, and back; returns the frame it first draws. */
    awayAndBack: async (): Promise<DrawnBoard> => {
      view.rerender(<></>);
      view.rerender(host());
      board = view.getByTestId("hex-board-map");
      canvas = board.querySelector("canvas")!;
      await drawFirstLayout();
      const first = drawn();
      settle();
      return first;
    },
    close: () => view.unmount(),
  };
}
