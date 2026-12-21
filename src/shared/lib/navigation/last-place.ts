import { HOME_QUERY_KEYS } from "./screen-searches";

/**
 * Where the map was last looked at in one folder: the address values that decide the map's picture
 * and the free camera of each view. The app keeps one per folder through Rust
 * (`src-tauri/src/vault/last_place.rs`), so a relaunch opens where the person left.
 *
 * Which address keys are the place (`docs/specs/2026-12-21-reopen-where-you-left.md`):
 * the selection, expanded parents, realm, category, a finished path, the mode, impact, the recent
 * window and the lens. One-time acts (`create`, `workbench`, `edit`, `ask`), dormant keys (`hub`,
 * `pulse`), concept sets (`constellation`) and the preferences kept elsewhere (`view`, `index`) are
 * never stored. `scope-registry.contract.test.ts` holds every key to this list.
 */
export const LAST_PLACE_KEYS = [
  HOME_QUERY_KEYS.project,
  HOME_QUERY_KEYS.open,
  HOME_QUERY_KEYS.realm,
  HOME_QUERY_KEYS.category,
  HOME_QUERY_KEYS.pathSource,
  HOME_QUERY_KEYS.pathTarget,
  HOME_QUERY_KEYS.mode,
  HOME_QUERY_KEYS.impact,
  HOME_QUERY_KEYS.recent,
  HOME_QUERY_KEYS.lens,
] as const;

export type LastPlaceKey = (typeof LAST_PLACE_KEYS)[number];
export type LastPlace = Partial<Record<LastPlaceKey, string>>;

/** The flat map's free camera: a world centre and a scale. */
export interface FlatCamera { x: number; y: number; scale: number }
/** Hex's: the board point at the room's centre, and the cell size relative to the rest fit's. */
export interface HexCamera { bx: number; by: number; zoom: number }
/** Neural's: the flat camera plus the dome's turn and tilt, in radians. */
export interface NeuralCamera extends FlatCamera { yaw: number; pitch: number }

export interface LastPlaceCameras { flat?: FlatCamera; hex?: HexCamera; neural?: NeuralCamera }
export type MapCameraView = keyof LastPlaceCameras;

export interface LastPlaceRecord {
  v: 1;
  /** Stamped by Rust on every write. */
  savedAt: number;
  place: LastPlace;
  cameras: LastPlaceCameras;
}

type AddressSearch = Readonly<Partial<Record<string, string | undefined>>>;

const MAP_ADDRESS_KEYS: readonly string[] = Object.values(HOME_QUERY_KEYS);

/** Whether the map's address names nothing: no key the map reads, so nothing the person asked for. */
export function isBareMapAddress(search: AddressSearch): boolean {
  return MAP_ADDRESS_KEYS.every((key) => search[key] === undefined || search[key] === "");
}

/**
 * The address keys that name one folder's concepts, as a switch clears them
 * (`clearVaultScopedRouteState`): they never carry into another folder.
 */
const FOLDER_KEYS: readonly string[] = [
  HOME_QUERY_KEYS.project,
  HOME_QUERY_KEYS.category,
  HOME_QUERY_KEYS.hub,
  HOME_QUERY_KEYS.pathSource,
  HOME_QUERY_KEYS.pathTarget,
  HOME_QUERY_KEYS.pathSourceAlias,
  HOME_QUERY_KEYS.pathTargetAlias,
  HOME_QUERY_KEYS.open,
  HOME_QUERY_KEYS.realm,
  HOME_QUERY_KEYS.constellation,
  HOME_QUERY_KEYS.edit,
];

/** The address without another folder's concepts: their keys, a path mode and an open editor go. */
export function withoutFolderKeys(search: AddressSearch): Partial<Record<string, string | undefined>> {
  const kept: Partial<Record<string, string | undefined>> = { ...search };
  for (const key of FOLDER_KEYS) delete kept[key];
  if (kept[HOME_QUERY_KEYS.mode] === "path") delete kept[HOME_QUERY_KEYS.mode];
  if (kept[HOME_QUERY_KEYS.workbench] === "edit") delete kept[HOME_QUERY_KEYS.workbench];
  return kept;
}

/**
 * The place an address holds. A path is a place only when it is finished: `mode=path` with both
 * ends; one end is a pick half made, so it, its mode and the selection it started from are left out.
 */
export function placeOfSearch(search: AddressSearch): LastPlace {
  const place: LastPlace = {};
  for (const key of LAST_PLACE_KEYS) {
    const value = search[key];
    if (typeof value === "string" && value !== "") place[key] = value;
  }
  const from = search[HOME_QUERY_KEYS.pathSource] || search[HOME_QUERY_KEYS.pathSourceAlias] || undefined;
  const to = search[HOME_QUERY_KEYS.pathTarget] || search[HOME_QUERY_KEYS.pathTargetAlias] || undefined;
  delete place.pathFrom;
  delete place.pathTo;
  if (place.mode === "path") {
    const source = from ?? place.p;
    if (source && to) {
      place.pathFrom = source;
      place.pathTo = to;
    } else delete place.mode;
    // The selection of a path address is its source, never a selection of its own.
    delete place.p;
  }
  return place;
}

export function samePlace(a: LastPlace, b: LastPlace): boolean {
  return LAST_PLACE_KEYS.every((key) => a[key] === b[key]);
}

export interface LastPlaceArrival {
  /** A record exists for the folder. */
  recorded: boolean;
  /** The folder is the person's own, verified and open; the example never is. */
  folderVerified: boolean;
  /** The address names no map key. */
  bareAddress: boolean;
  /** An "Add to Atlas" link is waiting or still being asked for. */
  installLinkWaiting: boolean;
  /** This folder's place already applied, or was passed over, in this run. */
  arrivedBefore: boolean;
}

/** Whether the stored place applies: once per folder per run, on a bare address, after verification. */
export function lastPlaceApplies(arrival: LastPlaceArrival): boolean {
  return (
    arrival.recorded &&
    arrival.folderVerified &&
    arrival.bareAddress &&
    !arrival.installLinkWaiting &&
    !arrival.arrivedBefore
  );
}
