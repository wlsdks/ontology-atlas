import { nativeInvoke } from "@/shared/lib/desktop-shell/native-invoke";
import { reportWebviewError } from "@/shared/lib/failures/report-webview-error";
import { afterRest, type CancelDelay } from "@/shared/lib/scheduling/delays";
import {
  placeKeysOnly,
  placeOfSearch,
  samePlace,
  type LastPlace,
  type LastPlaceCameras,
  type LastPlaceRecord,
  type MapCameraView,
} from "./last-place";

/**
 * The run's side of the last place: each folder's record as it stands now, the cameras still
 * waiting for the person's first move, and the writes to Rust. Tab-lifetime, like the in-memory
 * reading context; Rust's file is what outlives the run.
 *
 * Write rule: a camera is sent `CAMERA_REST_MS` after the last input of a gesture, its target, not
 * where it is drawn, and a change of place `PLACE_REST_MS` after its last change; a pointer release and the
 * page hiding send at once. One write is in flight at a time and the newest record follows it, so
 * the last one wins.
 */
export const CAMERA_REST_MS = 150;
/**
 * A change of place waits less: a held arrow key repeats every 30-83 ms on macOS, so its walk is
 * still one write, and the render that notes the change still leaves the write inside 150 ms.
 */
export const PLACE_REST_MS = 100;

interface FolderPlace {
  read: Promise<LastPlaceRecord | null> | null;
  /** The place and cameras as they stand in this run, once the stored record is known. */
  place: LastPlace | null;
  cameras: LastPlaceCameras;
  /** Views whose camera this run set or cleared, so the stored record never writes over them. */
  touched: Set<MapCameraView>;
  /** The cameras that apply until the person moves that view, or Fit. */
  held: LastPlaceCameras;
  /** The address values the stored record put on the address, so a missing one leaves quietly. */
  restored: LastPlace;
  /** The place was applied or passed over in this run. */
  arrived: boolean;
  changed: boolean;
  timer: CancelDelay | null;
  sending: Promise<void> | null;
}

const folders = new Map<string, FolderPlace>();
const listeners = new Set<() => void>();

function folderOf(root: string): FolderPlace {
  let folder = folders.get(root);
  if (!folder) {
    folder = { read: null, place: null, cameras: {}, touched: new Set(), held: {}, restored: {}, arrived: false, changed: false, timer: null, sending: null };
    folders.set(root, folder);
  }
  return folder;
}

function announce(): void {
  for (const listener of listeners) listener();
}

/** Calls `listener` whenever a held camera is let go. */
export function subscribeLastPlace(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The folder's stored record, asked of Rust once per run. Call it only for a verified folder the
 * person opened. A failed or absent answer is no record: the place is something Atlas can lose.
 */
export function readLastPlace(root: string): Promise<LastPlaceRecord | null> {
  const folder = folderOf(root);
  folder.read ??= (async () => {
    const invoke = nativeInvoke();
    const record = invoke
      ? await invoke<LastPlaceRecord | null>("last_place_read", { rootPath: root }).catch((error: unknown) => {
          reportWebviewError("unhandledrejection", error);
          // A place Atlas could not read is one it lost: the map opens at its usual framing, and
          // the app log keeps the failure.
          return null;
        })
      : null;
    // What this run already set wins over what the last run stored.
    folder.place ??= placeKeysOnly(record?.place ?? {});
    const stored = record?.cameras ?? {};
    folder.cameras = {
      flat: folder.touched.has("flat") ? folder.cameras.flat : stored.flat ?? folder.cameras.flat,
      hex: folder.touched.has("hex") ? folder.cameras.hex : stored.hex ?? folder.cameras.hex,
      neural: folder.touched.has("neural") ? folder.cameras.neural : stored.neural ?? folder.cameras.neural,
    };
    return record;
  })();
  return folder.read;
}

/** The folder whose place the map's address last carried: another folder on screen arrives by a switch. */
let standing: string | null = null;

/** Whether the map's address already carries this folder's place, so another mount decides nothing. */
export function lastPlaceStands(root: string): boolean {
  return standing === root;
}

/** The place to open `root` at: where this run last left it, else its stored record. */
export async function placeToOpen(root: string): Promise<LastPlaceRecord | null> {
  const stored = await readLastPlace(root);
  const folder = folderOf(root);
  return folder.arrived ? { v: 1, savedAt: 0, place: folder.place ?? {}, cameras: folder.cameras } : stored;
}

/** Whether the address still carries the place of the folder that stood before, not one asked for in the next. */
export function addressIsOtherFolders(root: string, search: Readonly<Partial<Record<string, string | undefined>>>): boolean {
  if (standing === null || standing === root) return false;
  return samePlace(folderOf(standing).place ?? {}, placeOfSearch(search));
}

/** Marks the folder's arrival as handled; `applied` is the stored record when its place was put on the address. */
export function arriveAtLastPlace(root: string, applied: LastPlaceRecord | null): void {
  const folder = folderOf(root);
  folder.arrived = true;
  standing = root;
  if (!applied) return;
  folder.restored = placeKeysOnly(applied.place);
  folder.held = { ...applied.cameras };
  announce();
}

/** The cameras that still apply in the folder, until the person moves each view or presses Fit. */
export function heldLastPlaceCameras(root: string | null): LastPlaceCameras {
  return root ? folderOf(root).held : EMPTY_CAMERAS;
}
const EMPTY_CAMERAS: LastPlaceCameras = {};

/** Whether `value` of `key` came from the stored place, so a miss of it is no error to report. */
export function isRestoredPlaceValue(root: string | null, key: keyof LastPlace, value: string | null): boolean {
  return root !== null && value !== null && folderOf(root).restored[key] === value;
}

export function restoredPlace(root: string | null): LastPlace {
  return root ? folderOf(root).restored : {};
}

/** The person moved `view` while a concept was selected: its held camera no longer applies, and nothing is stored. */
export function letGoHeldCamera(root: string, view: MapCameraView): void {
  letGo(folderOf(root), view);
}

function letGo(folder: FolderPlace, view: MapCameraView): void {
  if (!(view in folder.held)) return;
  const { [view]: _gone, ...rest } = folder.held;
  folder.held = rest;
  announce();
}

function send(root: string, folder: FolderPlace): void {
  folder.timer?.();
  folder.timer = null;
  folder.changed = true;
  if (folder.sending) return;
  const invoke = nativeInvoke();
  if (!invoke) return;
  folder.sending = (async () => {
    await readLastPlace(root);
    while (folder.changed) {
      folder.changed = false;
      const record = { v: 1, place: folder.place ?? {}, cameras: folder.cameras };
      // A refused write (the app closing, a folder no longer granted) keeps the last one stored.
      await invoke("last_place_write", { rootPath: root, record }).then(
        () => undefined,
        (error: unknown) => reportWebviewError("unhandledrejection", error),
      );
    }
  })().finally(() => {
    folder.sending = null;
  });
}

/**
 * The place on the address changed: sent `PLACE_REST_MS` after the last change, so a held arrow key
 * walking the selection is one write, like a gesture.
 */
export function noteLastPlace(root: string, place: LastPlace): void {
  const folder = folderOf(root);
  if (folder.place !== null && samePlace(folder.place, place)) return;
  folder.place = { ...place };
  sendAtRest(root, folder, PLACE_REST_MS);
}

function sendAtRest(root: string, folder: FolderPlace, ms: number): void {
  folder.timer?.();
  folder.timer = afterRest(() => {
    folder.timer = null;
    send(root, folder);
  }, ms);
}

/**
 * The person moved `view`'s free camera to `camera` (its target), or brought it back to the usual
 * framing (`null`). A held camera of the view is let go. `settled` (a release) sends at once.
 */
export function noteLastPlaceCamera(root: string, view: MapCameraView, camera: LastPlaceCameras[MapCameraView] | null, settled: boolean): void {
  const folder = folderOf(root);
  folder.touched.add(view);
  letGo(folder, view);
  if (camera) folder.cameras = { ...folder.cameras, [view]: camera };
  else {
    const { [view]: _cleared, ...rest } = folder.cameras;
    folder.cameras = rest;
  }
  if (settled || camera === null) {
    send(root, folder);
    return;
  }
  sendAtRest(root, folder, CAMERA_REST_MS);
}

/** Sends every write still waiting for its rest; the page is going away or out of sight. */
export function flushLastPlaces(): void {
  for (const [root, folder] of folders) if (folder.timer) send(root, folder);
}

