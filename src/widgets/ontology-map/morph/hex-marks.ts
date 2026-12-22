import type { MapLayoutMark } from "@/shared/lib/map-canvas/map-layout-morph-store";
import type { HexPlacementRecord } from "@/shared/lib/open-vault/view-layout/hex-layout-wire";
import { collectCanvasObstacles, computeFreeArea, sidePanelSide, type Rect } from "../interaction/free-area";
import { fitHexRadius, hexBandFor, HEX_BAND_NAMES, hexGutter } from "../model/board/face/hex-bands";
import { askRustForMapModel } from "../model/map-model";
import { askHexBoard } from "../model/board/hex-board-answer";
import type { HexBoardLayout, HexTile } from "../model/board/hex-board-shapes";
import { buildBoardScene, isSlabBand, reliefLiftPx } from "../board/board-scene";
import { declaredDependents } from "../board/relief-metric";
import { projectReliefPoint, RELIEF_PITCH_REST, type ReliefView } from "../board/relief-projection";
import type { HexBoardTokens } from "../tokens/read-hex-board-tokens";
import type { OntologyMapEdge, OntologyMapNode } from "../ui/OntologyMap";

const ROOM_TOP = 96;
const ROOM_UNDER_TOOLBAR = 24;
/** The board's footer, toggles over a three-line legend, standing one chrome tile above the map's bottom row. */
const ROOM_BOTTOM = 168;
const ROOM_RIGHT = 72;
const ROOM_LEFT_PAD = 16;
const TOP_LANE_REACH = 48;
const EDGE_REACH = 8;

export interface HexCamera {
  R: number;
  ox: number;
  oy: number;
}

export interface MapChrome {
  free: Rect;
  blocks: Rect[];
}

/** Chrome is every control over the canvas except those inside `board`, and with `pastInspector` a chosen concept's panel at the right. */
export function hexMapChrome(canvas: HTMLCanvasElement | null, board: Element | null = canvas, pastInspector = false): MapChrome | null {
  if (!canvas) return null;
  const r = canvas.getBoundingClientRect();
  const canvasRect = { x: r.x, y: r.y, width: r.width, height: r.height };
  const own = board ?? canvas;
  const panels = collectCanvasObstacles(own, canvasRect);
  const free = computeFreeArea(canvasRect, pastInspector ? panels.filter((panel) => sidePanelSide(panel, canvasRect) !== "right") : panels);
  const small = collectCanvasObstacles(own, canvasRect, { minSide: 12 });
  const lane = small.filter(
    (b) => b.cameraObstacle !== "side-panel" && b.height < canvasRect.height * 0.6 && b.width < canvasRect.width * 0.6,
  );
  let left = free.x;
  let top = free.y;
  const right = free.x + free.width;
  const bottom = free.y + free.height;
  const floor = Math.min(bottom, r.y + r.height - ROOM_BOTTOM);
  for (const b of lane) {
    if (b.y <= canvasRect.y + TOP_LANE_REACH) top = Math.max(top, b.y + b.height);
  }
  for (const b of lane) {
    if (b.y + b.height <= top || b.y >= floor) continue;
    if (b.x <= left + EDGE_REACH && b.x + b.width > left) left = Math.max(left, b.x + b.width);
  }
  const rel = (b: Rect): Rect => ({ x: b.x - r.x, y: b.y - r.y, width: b.width, height: b.height });
  const out =
    right - left > 80 && bottom - top > 80 ? { x: left, y: top, width: right - left, height: bottom - top } : free;
  return { free: rel(out), blocks: small.map(rel) };
}

export function hexFreeArea(canvas: HTMLCanvasElement | null, board: Element | null = canvas): Rect | null {
  return hexMapChrome(canvas, board)?.free ?? null;
}

const ROOM_REST_SLACK = 12;

export function roomMovesRest(previous: Rect | null, next: Rect): boolean {
  if (!previous) return true;
  return (
    Math.abs(previous.x - next.x) > ROOM_REST_SLACK ||
    Math.abs(previous.y - next.y) > ROOM_REST_SLACK ||
    Math.abs(previous.x + previous.width - (next.x + next.width)) > ROOM_REST_SLACK ||
    Math.abs(previous.y + previous.height - (next.y + next.height)) > ROOM_REST_SLACK
  );
}

/**
 * The room the board rests in. A glide into the board predicts it before the board mounts, so
 * only chrome outside `board` is measured and the board's own footer is reserved instead. The rest
 * is the map with nothing chosen, so a concept's panel never counts.
 */
export function readHexRoom(canvas: HTMLCanvasElement | null, width: number, height: number, board: Element | null = canvas): Rect {
  const free = hexMapChrome(canvas, board, true)?.free ?? { x: 0, y: 0, width, height };
  const x = free.x + ROOM_LEFT_PAD;
  const y = Math.max(free.y + ROOM_UNDER_TOOLBAR, ROOM_TOP);
  const right = Math.min(free.x + free.width, width - ROOM_RIGHT);
  const bottom = Math.min(free.y + free.height, height - ROOM_BOTTOM - ROOM_UNDER_TOOLBAR);
  return { x: Math.round(x), y: Math.round(y), width: Math.max(80, Math.round(right - x)), height: Math.max(80, Math.round(bottom - y)) };
}

export function hexRestCamera(layout: HexBoardLayout, room: Rect): HexCamera {
  const b = layout.bounds;
  const R = fitHexRadius(b, { width: room.width, height: room.height });
  return {
    R,
    ox: room.x + room.width / 2 - ((b.minX + b.maxX) / 2) * R,
    oy: room.y + room.height / 2 - ((b.minY + b.maxY) / 2) * R,
  };
}

function hexFace(tile: HexTile, T: HexBoardTokens): { fill: string; stroke: string } {
  if (tile.kind === "project") return { fill: T.faceProject[0], stroke: T.hub };
  if (tile.kind === "domain") return { fill: T.faceDomain[0], stroke: T.rimDomain };
  return { fill: T.face, stroke: T.rim };
}

export interface HexMarkRelief extends ReliefView {
  heightOf: (tile: HexTile) => number;
}

export function hexMarks(
  layout: HexBoardLayout,
  cam: HexCamera,
  T: HexBoardTokens,
  alphaOf: (id: string) => number,
  relief?: HexMarkRelief,
): MapLayoutMark[] {
  const size = cam.R - hexGutter(cam.R);
  return layout.tiles.map((tile) => ({
    id: tile.id,
    x: cam.ox + tile.x * cam.R,
    y: relief ? projectReliefPoint(0, cam.oy + tile.y * cam.R, relief.heightOf(tile), relief).y : cam.oy + tile.y * cam.R,
    size,
    shape: "hex" as const,
    ...hexFace(tile, T),
    alpha: alphaOf(tile.id),
  }));
}

/**
 * The marks the board draws at rest over `host`, on the layout it will ask for itself, so both
 * share one. Rejects when there is none.
 */
export function predictHexMarks({
  nodes,
  edges,
  kept,
  host,
  tokens,
  relief = false,
}: {
  nodes: readonly OntologyMapNode[];
  edges: readonly OntologyMapEdge[];
  kept: HexPlacementRecord | null;
  host: HTMLCanvasElement;
  tokens: HexBoardTokens;
  relief?: boolean;
}): Promise<MapLayoutMark[]> | null {
  const box = host.getBoundingClientRect();
  if (box.width <= 0 || box.height <= 0) return null;
  const room = readHexRoom(host, box.width, box.height);
  return Promise.resolve(askRustForMapModel(nodes, edges)).then(async (model) => {
    const { layout } = await askHexBoard(model, { aspect: room.width / Math.max(1, room.height), kept });
    const cam = hexRestCamera(layout, room);
    if (!relief) return hexMarks(layout, cam, tokens, () => 1);
    const scene = buildBoardScene(layout, declaredDependents(model));
    const slabs = isSlabBand(hexBandFor(cam.R, HEX_BAND_NAMES), cam.R);
    const heightOf = (tile: HexTile) => reliefLiftPx(scene, layout, tile, cam.R, slabs);
    return hexMarks(layout, cam, tokens, () => 1, { pitch: RELIEF_PITCH_REST, pivotY: room.y + room.height / 2, heightOf });
  });
}
