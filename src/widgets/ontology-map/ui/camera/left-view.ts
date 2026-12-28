import type { CameraTarget } from "@/shared/lib/map-canvas/camera/camera";
import { readArrivalMemory, writeArrivalMemory } from "@/shared/lib/navigation/route-arrival-memory-store";

import type { BoardSelectionMove, KeptHexCamera } from "../../model/board/hex-camera";
import type { HexCamera as Camera } from "../../morph/hex-marks";
import type { Rect } from "../../interaction/free-area";
import type { SelectionCamera } from "../../model/camera/flat-selection-camera";
import type { LeftDome } from "../../model/dome-view/left-dome";

/**
 * How one folder's map stood when the person went to another screen: coming back in the same run
 * finds the camera there at once, the selection included, with nothing replayed. Only the last map
 * view of a folder is kept; what a relaunch reopens is the folder's stored place (`last-place`).
 */
export interface LeftCanvasView {
  view: "flat" | "neural";
  slug: string | null;
  /** What the picture was fitted to: a camera no hand moved fits only the same room and the same folder. `talk` is how far the talk reached over it (`measureTalkReach`), which leaves the canvas its size. */
  fitted: { width: number; height: number; talk: number; concepts: number };
  camera: CameraTarget;
  /** The overview's scale the zoom was held to. A chosen concept folds the index in a narrow window, so one measured on the way back is larger and would push the camera in. */
  overviewScale: number;
  /** The person moved the camera, so it stands whatever the room is by now. */
  userDriven: boolean;
  /** The view the selection moved from and settled on; `untouched` while the person had not moved it since. */
  selection: { memory: SelectionCamera; untouched: boolean } | null;
  leash: { x: number; y: number } | null;
  /** Neural's cloud; null on Flat, and in Neural until its cloud is drawn. */
  dome: LeftDome | null;
}

/** How the hex board was left, in px of a board `size` large; `kept` says the same against the board's rest, for any other size. */
export interface LeftBoardView {
  view: "hex";
  slug: string | null;
  size: { w: number; h: number };
  /** The room the board was fitted to and laid out for: read again beside a concept's panel, it would fit smaller. */
  room: Rect;
  aspect: number;
  camera: Camera;
  kept: KeptHexCamera;
  selection: BoardSelectionMove | null;
  /** Fitted, with nothing chosen: in a room of another size it fits itself again. */
  atRest: boolean;
}

export type LeftView = LeftCanvasView | LeftBoardView;

const keyOf = (dataSourceKey: string) => `ontology-map:left-view:${dataSourceKey}`;

/** Keeps how the folder's map was left; null forgets it. */
export function keepLeftView(dataSourceKey: string, left: LeftView | null): void {
  writeArrivalMemory(keyOf(dataSourceKey), left);
}

/** How the folder's `view` was left, when it still holds `slug`: another concept asked for frames itself. */
export function leftCanvasViewOf(dataSourceKey: string, view: LeftCanvasView["view"], slug: string | null): LeftCanvasView | null {
  const left = readArrivalMemory<LeftView | null>(keyOf(dataSourceKey));
  return left && left.view !== "hex" && left.view === view && left.slug === slug ? left : null;
}

/** How the folder's board was left, whatever it held: the board answers another concept by moving, not by fitting anew. */
export function leftBoardViewOf(dataSourceKey: string): LeftBoardView | null {
  const left = readArrivalMemory<LeftView | null>(keyOf(dataSourceKey));
  return left && left.view === "hex" ? left : null;
}

/** Whether `left` still shows what it showed, now that `now` is what a fit would answer to. */
export function leftViewStands(left: LeftCanvasView, now: LeftCanvasView["fitted"]): boolean {
  const { width, height, talk, concepts } = left.fitted;
  return left.userDriven || (width === now.width && height === now.height && talk === now.talk && concepts === now.concepts);
}
