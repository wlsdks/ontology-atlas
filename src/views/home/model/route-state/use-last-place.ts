import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";

import { useLatestRef } from "@/shared/lib/use-latest-ref";

import { placeOfSearch, samePlace, type LastPlace, type LastPlaceCameras, type MapCameraView } from "@/shared/lib/navigation/last-place";
import {
  flushLastPlaces,
  heldLastPlaceCameras,
  letGoHeldCamera,
  noteLastPlace,
  noteLastPlaceCamera,
  subscribeLastPlace,
} from "@/shared/lib/navigation/last-place-store";
import { useMapReadingContext } from "@/shared/lib/navigation/map-reading-context";
import type { HomeSearch } from "@/shared/lib/navigation/screen-searches";

/**
 * Sends the folder's place to Rust whenever the address changes what the map draws. The address the
 * map arrived on is the baseline, so arriving writes nothing; leaving the page or hiding it sends any
 * camera still waiting for its rest. `root` is null for the example and the website.
 */
export function useLastPlaceWrites(root: string | null, search: HomeSearch): void {
  const previousRef = useRef<{ root: string; place: LastPlace } | null>(null);
  useEffect(() => {
    if (!root) return;
    const place = placeOfSearch(search);
    const before = previousRef.current;
    previousRef.current = { root, place };
    if (before === null || before.root !== root || samePlace(before.place, place)) return;
    noteLastPlace(root, place);
  }, [root, search]);

  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === "hidden") flushLastPlaces();
    };
    window.addEventListener("pagehide", flushLastPlaces);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", flushLastPlaces);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, []);
}

/** Keeps what the map's address shows for this run, which every door to the map leads back to (`useMapAddress`). */
export function useMapLeftAt(folder: object | null, search: HomeSearch): void {
  const { leaveAt } = useMapReadingContext(folder);
  useEffect(() => leaveAt(placeOfSearch(search)), [leaveAt, search]);
}

export type FreeCameraMove = (view: MapCameraView, camera: LastPlaceCameras[MapCameraView] | null, settled: boolean) => void;

/**
 * The cameras each view reopens on until the person moves it or presses Fit, and the report of a
 * move. Only the free camera is the place's: a move while a concept is selected is the selection's
 * framing, not where the person left the map.
 */
export function useLastPlaceCameras(root: string | null, selected: boolean): { held: LastPlaceCameras; moved: FreeCameraMove } {
  const held = useSyncExternalStore(
    subscribeLastPlace,
    () => heldLastPlaceCameras(root),
    () => heldLastPlaceCameras(null),
  );
  const selectedRef = useLatestRef(selected);
  const moved = useCallback<FreeCameraMove>(
    (view, camera, settled) => {
      if (!root) return;
      if (camera !== null && selectedRef.current) letGoHeldCamera(root, view);
      else noteLastPlaceCamera(root, view, camera, settled);
    },
    [root, selectedRef],
  );
  return { held, moved };
}
