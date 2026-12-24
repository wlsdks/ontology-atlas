/**
 * Declared once: duplicate `declare global` property types must match to the character.
 * Opens only with `?e2e=1`.
 */

import type { DialProbe } from "../../src/widgets/ontology-map/dial/dial-shapes";

export interface AtlasMapCamera {
  x: number;
  y: number;
  scale: number;
  width: number;
  height: number;
}

export interface AtlasMapNode {
  id: string;
  kind: string;
  label: string;
  x: number;
  y: number;
  draggable: boolean;
  hidden: boolean;
  /** Are these the two endpoints the contextual relation preview temporarily revealed past the density gate? */
  previewEndpoint: boolean;
  radius: number;
  /** The alpha the last frame drew the node at; 0 is not on screen even when `hidden` is false. */
  alpha?: number;
  appear?: number;
}

export interface AtlasMapProbe {
  camera: () => AtlasMapCamera | null;
  dial?: () => DialProbe | { owns: false };
  /** The agents' marks the last Flat frame drew. */
  agentMarks?: () => { discs: Record<string, { core: string; rim: string }>; dots: Record<string, string>; circles: { x: number; y: number; r: number; px: number; ink: string }[]; trips: { x: number; y: number }[] };
  /** What the last Flat frame drew of the last saves: new concepts' lines and sizes, new relations, and the outlines of what left. */
  arrivals?: () => { lines: { from: { x: number; y: number }; to: { x: number; y: number }; alpha: number }[]; relations: { key: string; reach: number; alpha: number }[]; gone: { alpha: number }[]; outlines: { at: { x: number; y: number }; alpha: number }[]; sizes: Record<string, number> };
  /** False while a Flat attention motion (wave, line draw, retract) is still running. */
  dialMotionSettled?: () => boolean;
  /**
   * Where the camera is heading, as opposed to where it is. Timing-free, so a
   * test can ask "did this aim the camera at the right place" without sampling
   * an interpolating position at an arbitrary wall-clock moment.
   */
  cameraTarget?: () => { x: number; y: number; scale: number } | null;
  /** The box the last frame held the camera's centre in, in `camera()` units: past it a drag springs back. */
  panLimits?: () => { minX: number; minY: number; maxX: number; maxY: number } | null;
  /** The ego bounds the last focus dive framed, canvas CSS px, and where it aimed their centre before the leash clamp. */
  focusFrame?: () => { left: number; right: number; top: number; bottom: number; aimX: number; aimY: number } | null;
  interaction?: () => { kind: "node" | "pan" | "idle"; nodeId: string | null };
  /** The node a press at `(x, y)` in canvas CSS px would grab, from the press's own hit test. */
  nodeAt?: (x: number, y: number) => string | null;
  /** Live DOM-derived horizontal obstruction, before static camera safety tokens. */
  obstacleInsets: () => { left: number; right: number } | null;
  /** The drawn edges: endpoints and the quadratic control point, in canvas CSS px. */
  edges: () => Array<{
    sourceId: string;
    targetId: string;
    kind: string;
    ax: number;
    ay: number;
    bx: number;
    by: number;
    controlX: number;
    controlY: number;
  }>;
  selection: () => { nodeId: string | null; edge: unknown };
  /** The name boxes the last frame drew, in canvas CSS px — how label collision is seen from outside. */
  labels: () => Array<{ nodeId: string; text: string; minX: number; maxX: number; minY: number; maxY: number }>;
  /** The relation captions the last frame placed, in canvas CSS px. */
  relationCaptions?: () => Array<{ edgeId: string; text: string; minX: number; maxX: number; minY: number; maxY: number }>;
  nodes: () => AtlasMapNode[];
  /**
   * The node id this frame treated as hovered (null if none). The cursor on the canvas
   * and a row hover in the side panels (chat, datasheet) produce **the same value** —
   * it is copied verbatim from what the frame actually used, so it cannot diverge from
   * the screen.
   */
  hover: () => string | null;
  /** The last frame the idle gate kept awake, and why. */
  idleDebug: () => { lastActive: { t: number; causes: string[] } | null };
}

/** The ellipse a press turns Neural from, canvas CSS px: `__atlasMap.dome().grip`. */
export interface NeuralGrip {
  x: number;
  y: number;
  halfWidth: number;
  halfHeight: number;
}

export interface HexBoardProbe {
  /** The last painted frame, in fractions of a canvas CSS px; `held` is what the hand holds now. */
  frame: () => {
    offset: [number, number];
    cellPx: number;
    pitch: number;
    held: "pan" | "tilt" | "idle";
    tiles: Record<string, [number, number]>;
  } | null;
}

declare global {
  interface Window {
    __atlasMap?: AtlasMapProbe;
    __atlasHexBoard?: HexBoardProbe;
  }
}
