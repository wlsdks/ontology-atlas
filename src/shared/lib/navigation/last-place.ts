import { HOME_QUERY_KEYS } from "./screen-searches";

/**
 * Where the map was last looked at in one folder: the address values that decide the map's picture
 * and the free camera of each view. The app keeps one per folder through Rust
 * (`src-tauri/crates/granted-vault/src/last_place.rs`), so a relaunch opens where the person left.
 *
 * Which address keys are the place (`docs/specs/2026-12-21-reopen-where-you-left.md`):
 * the selection, expanded parents, realm, category, a finished path, the mode, impact, the recent
 * window, the lens and the place or the line chosen in it. One-time acts (`create`, `workbench`, `edit`, `ask`), dormant keys (`hub`,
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
  HOME_QUERY_KEYS.lensPlace,
  HOME_QUERY_KEYS.line,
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

/** What a person can ask the map's address for: `view` and `index` only repeat preferences the map writes there itself. */
const ASKED_KEYS: readonly string[] = Object.values(HOME_QUERY_KEYS).filter((key) => key !== HOME_QUERY_KEYS.view && key !== HOME_QUERY_KEYS.index);

/** Whether the map's address asks for nothing the person chose. */
export function isBareMapAddress(search: AddressSearch): boolean {
  return ASKED_KEYS.every((key) => search[key] === undefined || search[key] === "");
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
  HOME_QUERY_KEYS.lensPlace,
  HOME_QUERY_KEYS.line,
];

/** The address without another folder's place: its concepts, its lens and window, and an open editor go. */
export function withoutFolderKeys(search: AddressSearch): Partial<Record<string, string | undefined>> {
  const kept: Partial<Record<string, string | undefined>> = { ...search };
  for (const key of [...FOLDER_KEYS, ...LAST_PLACE_KEYS]) delete kept[key];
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

/** Only the place's own keys of a stored place: a key outside the list, such as `ask`, never applies. */
export function placeKeysOnly(place: Readonly<Record<string, unknown>>): LastPlace {
  const kept: LastPlace = {};
  for (const key of LAST_PLACE_KEYS) {
    const value = place[key];
    if (typeof value === "string" && value !== "") kept[key] = value;
  }
  return kept;
}

export function samePlace(a: LastPlace, b: LastPlace): boolean {
  return LAST_PLACE_KEYS.every((key) => a[key] === b[key]);
}
