import { definePreference } from "./preference-storage/define-preference";

/** What the left rail draws: icons alone, each name beside its tile when pointed at, or every name under its icon. */
export const RAIL_NAME_CHOICES = ["icons", "names"] as const;

export type RailNames = (typeof RAIL_NAME_CHOICES)[number];

/**
 * Planted on `<html>` by the boot script before first paint and by a press in Settings, so the rail, the
 * frame that waits for it and everything laid out beside it take one width in the same style pass.
 */
export const RAIL_NAMES_ATTRIBUTE = "data-rail-names";

const railNamesPreference = definePreference<RailNames>({
  key: "atlas.appearance.rail-names",
  values: RAIL_NAME_CHOICES,
  fallback: "icons",
});

export const { fallback: DEFAULT_RAIL_NAMES, read: readRailNames, subscribe: subscribeRailNames, use: useRailNames } = railNamesPreference;

export function writeRailNames(value: RailNames): void {
  // The width first: what listens to the choice measures the rail as it now stands.
  if (typeof document !== "undefined") {
    if (value === DEFAULT_RAIL_NAMES) document.documentElement.removeAttribute(RAIL_NAMES_ATTRIBUTE);
    else document.documentElement.setAttribute(RAIL_NAMES_ATTRIBUTE, value);
  }
  railNamesPreference.write(value);
}

export function resetRailNames(): void {
  writeRailNames(DEFAULT_RAIL_NAMES);
}

/** `--app-nav-rail-width` for each choice, for arithmetic that runs before the rail is laid out. */
export const RAIL_WIDTH_PX: Readonly<Record<RailNames, number>> = { icons: 52, names: 64 };

export const readRailWidth = (): number => RAIL_WIDTH_PX[readRailNames()];

export const useRailWidth = (): number => RAIL_WIDTH_PX[useRailNames()];
