import { definePreference } from "./preference-storage/define-preference";

/**
 * What the app does at launch: `several` asks only when two or more known folders still exist,
 * `last` always reopens the last folder, `ask` always stops at the chooser.
 */
export type LaunchFolderChoice = "several" | "last" | "ask";

export const LAUNCH_FOLDER_CHOICES: readonly LaunchFolderChoice[] = ["several", "last", "ask"];

export const launchFolderPreference = definePreference<LaunchFolderChoice>({
  key: "ontology-atlas:launch-folder:v1",
  values: LAUNCH_FOLDER_CHOICES,
  fallback: "several",
});

/** Whether a launch stops at the chooser, from the choice and how many known folders still exist. */
export function launchStopsAtChooser(choice: LaunchFolderChoice, existingFolders: number): boolean {
  if (choice === "last") return false;
  if (choice === "ask") return existingFolders >= 1;
  return existingFolders >= 2;
}
