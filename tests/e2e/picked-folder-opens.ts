import type { Page } from "@playwright/test";

import { fakeOperations } from "./fake-operations";

/** The folder last picked on each page, and which answer of `projects_folder_opened` it is at. */
const pickedOn = new WeakMap<Page, { folder: string; number: number }>();

/**
 * Over a stand-in for the app that answers `pick_vault_directory`: the folder it picks holds no several projects,
 * so it opens at once, and no choice of projects was ever made. `fakeProjectsFolder`, installed later, answers in
 * place of this. A test that installs its stand-in again for a second visit calls this again too, because the new
 * stand-in replaces everything laid over the first.
 */
export async function pickedFolderOpens(page: Page): Promise<void> {
  const isFirst = !pickedOn.has(page);
  const picked = pickedOn.get(page) ?? { folder: "", number: 1 };
  if (isFirst) {
    pickedOn.set(page, picked);
    await page.exposeFunction("__pickedFolderIs", (folder: string) => void (picked.folder = folder));
  }
  await fakeOperations(page, {
    projects_folder_seen: () => ({ number: 1, look: { kind: "whole" }, isOver: true }),
    projects_folder_as_one: () => ({ path: picked.folder }),
    projects_folder_opened: () => ({ number: picked.number, opened: null }),
    projects_folder_choices: () => ({ choices: [] }),
    projects_folder_stop: () => null,
    projects_folder_reopen: () => {
      picked.number += 1;
      return null;
    },
  });
  await page.addInitScript(() => {
    type Invoke = (command: string, input?: unknown, options?: unknown) => Promise<unknown>;
    const shell = window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke }; __pickedFolderIs: (folder: string) => Promise<void> };
    const below = shell.__TAURI_INTERNALS__.invoke.bind(shell.__TAURI_INTERNALS__);
    shell.__TAURI_INTERNALS__.invoke = async (command, input, options) => {
      if (command !== "projects_folder_pick") return below(command, input, options);
      const folder = await below("pick_vault_directory", input, options);
      if (typeof folder === "string") await shell.__pickedFolderIs(folder);
      return folder;
    };
  });
}
