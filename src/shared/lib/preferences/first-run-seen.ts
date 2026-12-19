import { removeStoredText, writeStoredText } from "./preference-storage/browser-storage";
/** The question desk's first-use guide to search by meaning, in the installed app. */
export const MEANING_GUIDE_SEEN_KEY = "atlas.meaning.guide-seen";

export const FIRST_RUN_SEEN_ENTRIES: readonly (readonly [string, string])[] = [
  // The folder-first guidance sheet; this key alone reads '1'.
  ["vault-open-guide:auto:v1", "1"],
  ["atlas.library.guide-seen", "on"],
  [MEANING_GUIDE_SEEN_KEY, "on"],
];

export type GuideOverride = "off" | "reset";

export function resolveGuideOverride(search: string): GuideOverride | null {
  const value = new URLSearchParams(search).get("guides");
  return value === "off" || value === "reset" ? value : null;
}

export function applyFirstRunSeen(): void {
  if (typeof window === "undefined") return;
  for (const [key, value] of FIRST_RUN_SEEN_ENTRIES) {
    writeStoredText(key, value);
  }
}

export function clearFirstRunSeen(): void {
  if (typeof window === "undefined") return;
  for (const [key] of FIRST_RUN_SEEN_ENTRIES) {
    removeStoredText(key);
  }
}

export function applyGuideOverride(search: string): GuideOverride | null {
  const override = resolveGuideOverride(search);
  if (override === "off") applyFirstRunSeen();
  else if (override === "reset") clearFirstRunSeen();
  return override;
}
