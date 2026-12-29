import { removeStoredText } from "./preference-storage/browser-storage";

/** Keys of settings that left the app, whose value no longer decides anything. */
export const RETIRED_PREFERENCE_KEYS: readonly string[] = [
  "ontology-atlas:canvas-background:v1",
  "ontology-atlas:expand:v1",
  "ontology-atlas:footprint:v1",
  "ontology-atlas:glyph-set:v1",
  "ontology-atlas:guide-auto-start:v1",
  "vault-open-guide:auto:v1",
];

export function clearRetiredPreferenceKeys(): void {
  for (const key of RETIRED_PREFERENCE_KEYS) removeStoredText(key);
}
