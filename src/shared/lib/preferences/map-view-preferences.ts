import { useCallback, useSyncExternalStore } from "react";
import type { MapLayoutView } from "../map-canvas/map-layout-morph-store";
import { readOnOff, writeOnOff } from "./preference-storage/on-off-preference";
import { notifyPreferenceChange, subscribeToPreferenceChange } from "./preference-storage/preference-change-event";

const VIEW_3D_KEY = "atlas.appearance.view3d";

const DEFAULT_VIEW_3D = false;

function readView3d(): boolean {
  return readOnOff(VIEW_3D_KEY, DEFAULT_VIEW_3D);
}

const RETIRED_MAP_VIEW_KEYS = ["atlas.appearance.structure", "atlas.appearance.galaxy", "atlas.appearance.territories"];

const HEX_BOARD_KEY = "atlas.appearance.hex-board";

const DEFAULT_HEX_BOARD = false;

function readHexBoard(): boolean {
  return readOnOff(HEX_BOARD_KEY, DEFAULT_HEX_BOARD);
}

export function useHexBoard(): boolean {
  const getSnapshot = useCallback(() => readHexBoard(), []);
  const getServerSnapshot = useCallback(() => DEFAULT_HEX_BOARD, []);
  return useSyncExternalStore(subscribeToPreferenceChange, getSnapshot, getServerSnapshot);
}

export function useFlatMapView(): boolean {
  return useMapView() === "flat";
}

/** The view with nothing stored: the ordinary flat map. */
export const DEFAULT_MAP_VIEW: MapLayoutView = "flat";

/**
 * The picker's view from its stored flags; Neural wins over the flat-plane views. The 3D flag
 * without Neural's arrangement is the retired 3D tree, which opens the flat map.
 */
export function readMapView(): MapLayoutView {
  if (readView3d() && readNeuralArrangement()) return "neural";
  return readHexBoard() ? "hex" : "flat";
}

export function useMapView(): MapLayoutView {
  return useSyncExternalStore(subscribeToPreferenceChange, readMapView, () => DEFAULT_MAP_VIEW);
}

const HEX_RELIEF_KEY = "atlas.appearance.hex-relief";

export const DEFAULT_HEX_RELIEF = false;

export function readHexRelief(): boolean {
  return readOnOff(HEX_RELIEF_KEY, DEFAULT_HEX_RELIEF);
}

export function writeHexRelief(value: boolean): void {
  writeOnOff(HEX_RELIEF_KEY, value);
}

export function useHexRelief(): boolean {
  const getSnapshot = useCallback(() => readHexRelief(), []);
  const getServerSnapshot = useCallback(() => DEFAULT_HEX_RELIEF, []);
  return useSyncExternalStore(subscribeToPreferenceChange, getSnapshot, getServerSnapshot);
}

export type MapArrangement = "strata" | "coupling";

export const DEFAULT_MAP_ARRANGEMENT: MapArrangement = "strata";

/**
 * With the 3D flag on, `coupling` here opens Neural, the value older builds stored for it; any
 * other value, Strata's included, was the retired 3D tree and opens the flat map. Picking any
 * other view removes it.
 */
const MAP_ARRANGEMENT_KEY = "atlas.appearance.map-arrangement";
const NEURAL_ARRANGEMENT = "coupling";

function readNeuralArrangement(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(MAP_ARRANGEMENT_KEY) === NEURAL_ARRANGEMENT;
  } catch {
    return false;
  }
}

export function writeMapView(view: MapLayoutView): void {
  if (typeof window === "undefined") return;
  const neural = view === "neural";
  const writes: Array<[string, string]> = [
    [HEX_BOARD_KEY, view === "hex" ? "on" : "off"],
    ...(neural ? [[MAP_ARRANGEMENT_KEY, NEURAL_ARRANGEMENT] as [string, string]] : []),
    [VIEW_3D_KEY, neural ? "on" : "off"],
  ];
  for (const [key, value] of writes) {
    let unchanged = false;
    try {
      unchanged = window.localStorage.getItem(key) === value;
    } catch {}
    if (!unchanged) {
      try {
        window.localStorage.setItem(key, value);
      } catch {}
    }
  }
  const removed = neural ? RETIRED_MAP_VIEW_KEYS : [...RETIRED_MAP_VIEW_KEYS, MAP_ARRANGEMENT_KEY];
  for (const key of removed) {
    try { window.localStorage.removeItem(key); } catch {}
  }
  notifyPreferenceChange();
}
